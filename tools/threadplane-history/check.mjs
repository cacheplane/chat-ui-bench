import assert from 'node:assert/strict';
import { run, mode, count, fixture, load, gap, scroller, frames, row, visible } from './runner.mjs';

async function matrix(renderer, open) {
  const burst = process.env.BURST === '1';
  for (const journey of ['follow', 'history-reading']) {
    const { history, events } = fixture(journey);
    const { p, start, send, close } = await open();
    const mounted = await load(p, history);
    if (renderer === 'measured') assert.ok(mounted < count);
    const reading = journey === 'history-reading';
    let id;
    const top = () =>
      p.evaluate((id) => {
        const el = document.querySelector('chat-message[data-message-id="' + id + '"]');
        if (!el)
          throw Error(
            'Reader lost ' +
              id +
              ' at ' +
              document.querySelector('.chat-scroll').scrollTop +
              ' mounted ' +
              Array.from(document.querySelectorAll('chat-message'), (e) => e.dataset.messageId).slice(0, 12)
          );
        return el.getBoundingClientRect().top;
      }, id);
    let initial = await gap(p);
    assert.ok(Math.abs(initial) <= 2);
    let maxDrift = 0;
    const samples = [];
    await start();
    const deltas = events.filter((e) => e.type === 'text-delta');
    let offset = 0;
    // Gate delivery on observed partial output so a busy machine cannot skip the checks.
    for (const n of [1, 25, 50, 75, 100, 125, 150, 175, 200]) {
      const batch = events.slice(offset, n + 1);
      if (burst) send(batch);
      else {
        for (const event of batch) {
          if (event.sequence)
            await new Promise((r) =>
              setTimeout(r, event.scheduledMs - events[event.sequence - 1].scheduledMs)
            );
          send([event]);
        }
      }
      offset = n + 1;
      const expected = deltas
        .slice(0, n)
        .map((e) => e.text)
        .join('');
      await p.waitForFunction(
        (n) => benchHost.readMatrixProgress().responseCharacters === n,
        expected.length,
        { timeout: 15000 }
      );
      await frames(p);
      const progress = await p.evaluate(() => benchHost.readMatrixProgress());
      assert.equal(progress.operation.status, 'pending');
      assert.equal(progress.running, true);
      assert.equal(progress.error, null);
      if (reading && n === 1) {
        const box = await scroller(p).boundingBox();
        await p.mouse.move(box.x + box.width / 2, box.y + 120);
        await p.mouse.wheel(0, -Math.round(box.height * 2));
        await frames(p, 16);
        assert.ok((await gap(p)) > box.height);
        id = await scroller(p).evaluate((s) => {
          const b = s.getBoundingClientRect();
          return Array.from(s.querySelectorAll('chat-message')).find((e) => {
            const r = e.getBoundingClientRect();
            return r.bottom > b.top + 5 && r.top < b.bottom;
          })?.dataset.messageId;
        });
        assert.ok(id?.startsWith('history-'));
        initial = await top();
      }
      samples.push(reading ? (await top()) - initial : await gap(p));
      maxDrift = Math.max(maxDrift, Math.abs(samples.at(-1)));
    }
    send(events.slice(offset), true);
    await p.evaluate(async () => {
      await window.done;
    });
    await frames(p);
    const result = await p.evaluate(() => ({
      progress: benchHost.readMatrixProgress(),
      check: benchHost.checkpoint(),
      received: benchHost
        .drainEvidence()
        .filter((e) => e.kind === 'receipt')
        .map((e) => e.data.event),
    }));
    assert.deepEqual(result.received, events);
    const { progress, check } = result;
    assert.equal(progress.operation.status, 'fulfilled');
    assert.equal(progress.error, null);
    assert.equal(progress.running, false);
    assert.equal(check.count, count + 1);
    assert.equal(check.last.id, events[0].messageId);
    assert.equal(check.last.text, deltas.map((e) => e.text).join(''));
    assert.equal(check.last.outcome, 'success');
    if (reading) {
      maxDrift = Math.max(maxDrift, Math.abs((await top()) - initial));
      assert.ok(await visible(row(p, id)));
      await p.locator('chat-scroll-bubble button').press('Enter', { timeout: 5000 });
      await p.waitForFunction(
        () => {
          const s = document.querySelector('.chat-scroll');
          return s.scrollHeight - s.scrollTop - s.clientHeight <= 2;
        },
        null,
        { timeout: 5000 }
      );
      await frames(p);
    }
    const finalGap = await gap(p);
    const answer = row(p, check.last.id);
    assert.ok(await visible(answer));
    const normalize = (text) => text.replace(/\s+/g, ' ').trim();
    assert.ok(
      normalize(await answer.innerText()).includes(normalize(check.last.text)),
      'Missing rendered prose'
    );
    console.log(
      JSON.stringify({
        renderer,
        journey,
        burst,
        mounted,
        terminalMounted: check.mounted,
        receipts: events.length,
        chars: check.last.text.length,
        initial,
        samples,
        maxDrift,
        finalGap,
      })
    );
    assert.ok(Math.abs(finalGap) <= 2);
    if (maxDrift > 2) {
      console.error('Scroll tolerance exceeded at a stream checkpoint', renderer, journey, maxDrift);
      process.exitCode = 1;
    }
    await close();
  }
}
if (mode === 'matrix') await run(matrix);
else if (['live', 'access', 'stress'].includes(mode)) await run((await import('./' + mode + '.mjs')).default);
else throw Error('Unknown mode');

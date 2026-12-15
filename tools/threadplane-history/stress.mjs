import assert from 'node:assert/strict';
import { fixture, load, row, visible, frames, step, count, gap } from './runner.mjs';

export default async function stress(renderer, open) {
  const { p, start, send, close } = await open();
  const { history, events } = fixture('follow');
  const middle = count / 2,
    target = history[middle].id;
  history[middle].text = '## Search hit\n\n**Important** message.\n\n```ts\nconst value = 42;\n```';
  const initial = await load(p, history);
  p.setDefaultTimeout(12000);
  await start();
  let sequence = 0;
  const deliver = async (n) => {
    send(events.slice(sequence, n + 1));
    sequence = n + 1;
    const size = events.slice(0, sequence).reduce((total, e) => total + e.text.length, 0);
    try {
      await p.waitForFunction((size) => benchHost.readMatrixProgress().responseCharacters === size, size);
    } catch (error) {
      console.error(
        'Stream stalled',
        n,
        await p.evaluate(() => ({
          progress: benchHost.readMatrixProgress(),
          received: benchHost.drainEvidence().filter((e) => e.kind === 'receipt').length,
        }))
      );
      throw error;
    }
    await frames(p);
    assert.equal(await p.evaluate(() => benchHost.readMatrixProgress().operation.status), 'pending');
  };
  await deliver(1);
  const snapshots = [];
  const inspect = async (label, id) => {
    await frames(p);
    const el = row(p, id);
    const focused = await el.evaluate((e) => e === document.activeElement);
    const mounted = await p.locator('chat-message').count();
    const inView = await visible(el);
    snapshots.push({ label, mounted, focused, inView });
    assert.ok(focused && inView, JSON.stringify(snapshots));
    if (renderer === 'measured') assert.ok(mounted < 50);
  };
  const race = Array.from({ length: 32 }, (_, i) => history[(i * 173) % count].id).concat(target);
  const results = await p.evaluate((ids) => Promise.all(ids.map((id) => benchHost.jump(id, true))), race);
  assert.deepEqual(results, [...race.slice(1).map(() => 'superseded'), 'scrolled']);
  await inspect('race', target);
  assert.match(await row(p, target).locator('pre').innerText(), /const value/);
  await deliver(25);
  await inspect('stream', target);
  for (const [width, n] of [
    [390, 50],
    [1024, 75],
    [1280, 100],
  ]) {
    await p.setViewportSize({ width, height: 800 });
    await deliver(n);
    await inspect('width-' + width, target);
  }
  // Simulate a late media load in the focused answer without changing the agent.
  await row(p, target).evaluate((el) => {
    const part = document.createElement('div');
    part.id = 'delayed';
    part.style.height = '460px';
    el.appendChild(part);
  });
  await deliver(125);
  await inspect('expanded', target);
  await p.locator('#delayed').evaluate((el) => el.remove());
  await deliver(150);
  await inspect('collapsed', target);
  await step(p, history[2].id, true);
  await deliver(175);
  await inspect('near-start', history[2].id);
  assert.equal(await p.evaluate(() => benchHost.jump('absent', true)), 'not-found');
  await inspect('missing', history[2].id);
  await step(p, target, true);
  await deliver(200);
  await inspect('revisit', target);
  send(events.slice(sequence), true);
  await p.evaluate(async () => {
    await window.done;
  });
  await inspect('complete', target);
  const check = await p.evaluate(() => benchHost.checkpoint());
  const received = await p.evaluate(() =>
    benchHost
      .drainEvidence()
      .filter((e) => e.kind === 'receipt')
      .map((e) => e.data.event)
  );
  assert.deepEqual(received, events);
  assert.equal(check.last.text, events.map((e) => e.text).join(''));
  await p.locator('chat-scroll-bubble button').press('Enter');
  await frames(p, 24);
  const finalGap = await gap(p);
  console.log(
    JSON.stringify({
      renderer,
      initial,
      superseded: results.length - 1,
      checkpoints: snapshots.length,
      peak: Math.max(...snapshots.map((s) => s.mounted)),
      finalGap,
    })
  );
  assert.ok(Math.abs(finalGap) <= 2);
  await close();
}

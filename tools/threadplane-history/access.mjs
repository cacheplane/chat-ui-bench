import assert from 'node:assert/strict';
import { fixture, load, row, visible, frames, step, axe, count, listen } from './runner.mjs';

export default async function access(renderer, open) {
  const { p, start, send, close } = await open();
  p.setDefaultTimeout(5000);
  const { history, events } = fixture('follow');
  // Optional listening pass. Never changes system accessibility settings.
  const pause = async () => {
    if (listen) await new Promise((resolve) => setTimeout(resolve, 4000));
  };
  if (listen)
    history.forEach((m, i) => {
      m.text = 'Marker ' + (i + 1) + '. Test message.';
    });
  await load(p, history);
  const region = p.getByRole('region', { name: 'Conversation' });
  await region.focus();
  await pause();
  const focused = async (i) => {
    await frames(p, 3);
    const el = row(p, history[i].id);
    assert.ok(await visible(el));
    assert.ok(await el.evaluate((e) => e === document.activeElement));
    if (renderer === 'measured') {
      assert.equal(await el.getAttribute('role'), 'listitem');
      assert.equal(await el.getAttribute('aria-posinset'), String(i + 1));
      assert.equal(await el.getAttribute('aria-setsize'), String(count));
    }
    assert.ok((await el.ariaSnapshot()).includes(history[i].text.slice(0, 20)));
    await pause();
  };
  if (renderer === 'measured') {
    await p.keyboard.press('Home');
    await focused(0);
    for (let i = 1; i <= 16; i++) {
      await p.keyboard.press('ArrowDown');
      await focused(i);
    }
    await p.keyboard.press('End');
    await focused(count - 1);
    await p.keyboard.press('ArrowUp');
    await focused(count - 2);
  }
  await step(p, history.at(-1).id, true);
  await focused(count - 1);
  await region.focus();
  await start();
  send(events.slice(0, 4));
  await p.waitForFunction(() => benchHost.readMatrixProgress().responseCharacters > 0);
  await frames(p);
  const status = p.locator('chat .chat-sr-only[role="status"]');
  assert.equal(await status.textContent(), '');
  await pause();
  send(events.slice(4), true);
  await p.evaluate(async () => {
    await window.done;
  });
  await frames(p);
  assert.equal(await status.textContent(), 'Response complete.');
  await pause();
  await p.addScriptTag({ path: axe });
  const violations = await p.evaluate(async () => {
    const results = await axe.run(document, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
    });
    return results.violations.map((v) => ({ id: v.id, n: v.nodes.length, first: v.nodes[0].target }));
  });
  console.log(
    JSON.stringify({
      renderer,
      listen,
      traversal: renderer === 'measured' ? 19 : 0,
      announcement: true,
      violations,
    })
  );
  if (violations.length) process.exitCode = 1;
  await close();
}

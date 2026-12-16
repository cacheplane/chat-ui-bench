import assert from 'node:assert/strict';
import { fixture, frames, count, row } from './runner.mjs';

const api = 'http://127.0.0.1:20247/threads';
async function post(path, body) {
  const response = await fetch(api + path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw Error((await response.text()).slice(0, 300));
  return response.json();
}
export default async function live(renderer, open) {
  const { thread_id: id } = await post('', { metadata: { graph_id: 'benchmark' } });
  const messages = fixture('follow').history.map((m) => ({
    type: m.role === 'user' ? 'human' : 'ai',
    id: m.id,
    content: m.text,
  }));
  await post('/' + id + '/state', { values: { messages }, as_node: 'reply' });
  const query = '&live&thread=' + id;
  const { p, close } = await open(query);
  p.on('response', (r) => {
    if (r.status() >= 400) console.log(r.status(), new URL(r.url()).pathname);
  });
  const ready = async (page, n) => {
    await page.waitForFunction(
      (n) => {
        const a = benchHost.agent;
        if (a.error()) throw Error(String(a.error()));
        return !a.isThreadLoading() && a.status() !== 'running' && a.messages().length === n;
      },
      n,
      { timeout: 20000 }
    );
    await frames(page);
  };
  const verify = async (page, text) => {
    await ready(page, count + 2);
    const actual = await page.evaluate(() => benchHost.transcript());
    assert.deepEqual(
      actual.slice(0, count).map((m) => m.id),
      messages.map((m) => m.id)
    );
    assert.deepEqual(
      actual.slice(-2).map((m) => m.text),
      [text, 'Answer to ' + text + '.']
    );
    const answer = actual.at(-1);
    assert.equal(answer.outcome, 'success');
    await row(page, answer.id).getByText(answer.text, { exact: true }).first().waitFor({ timeout: 5000 });
    return actual.slice(-2).map((m) => m.id);
  };
  const button = (name) => p.getByRole('button', { name, exact: true }).last();
  const activate = async (name) => button(name).press('Enter', { timeout: 5000 });
  try {
    await ready(p, count);
    const mounted = await p.locator('chat-message').count();
    await p.evaluate(() => {
      window.submission = benchHost.agent.submit({ message: 'alpha' });
    });
    await p.waitForFunction(
      () => {
        const m = benchHost.agent.messages().at(-1);
        return (
          m.role === 'assistant' &&
          m.delivery.phase === 'streaming' &&
          m.content.length > 0 &&
          m.content.length < 16
        );
      },
      null,
      { timeout: 10000 }
    );
    await p.evaluate(async () => {
      await window.submission;
    });
    const original = await verify(p, 'alpha');
    console.log('streamed', renderer, mounted);
    // Pointer controls are revealed on hover. Reopen by keyboard after Escape.
    const prompt = row(p, original[0]);
    await prompt.hover();
    await prompt.getByRole('button', { name: 'Edit message', exact: true }).click({ timeout: 5000 });
    const editor = p.locator('chat-message-editor textarea');
    await editor.press('Home');
    assert.ok(await editor.evaluate((e) => e === document.activeElement));
    await editor.press('Escape');
    await frames(p);
    assert.equal(await editor.count(), 0);
    await activate('Edit message');
    await editor.fill('bravo', { timeout: 4000 });
    await editor.press('Control+Enter');
    await p.waitForFunction(
      () => benchHost.agent.messages().some((m) => m.content === 'Answer to bravo.'),
      null,
      { timeout: 15000 }
    );
    const edited = await verify(p, 'bravo');
    await activate('Previous version');
    await frames(p);
    assert.deepEqual(await verify(p, 'alpha'), original);
    await activate('Next version');
    await frames(p);
    assert.deepEqual(await verify(p, 'bravo'), edited);
    await activate('Regenerate response');
    await p.waitForFunction((id) => benchHost.agent.messages().at(-1)?.id !== id, edited[1], {
      timeout: 10000,
    });
    const regenerated = await verify(p, 'bravo');
    assert.notEqual(regenerated[1], edited[1]);
    await close();
    const restored = await open(query);
    assert.deepEqual(await verify(restored.p, 'bravo'), regenerated);
    await restored.close();
    console.log(
      JSON.stringify({
        renderer,
        mounted,
        partial: true,
        edit: true,
        previous: true,
        next: true,
        regenerate: true,
        reload: true,
      })
    );
  } catch (error) {
    if (!p.isClosed())
      console.log(
        await p.evaluate(() => [
          benchHost.agent.status(),
          String(benchHost.agent.error()),
          benchHost.agent.messages().length,
          benchHost.agent
            .messages()
            .slice(-2)
            .map((m) => [m.role, String(m.content).slice(0, 27), m.delivery]),
          Array.from(document.querySelectorAll('button'), (b) => b.ariaLabel).slice(-14),
        ])
      );
    throw error;
  }
}

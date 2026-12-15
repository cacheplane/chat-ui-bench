import { Component, provideZonelessChangeDetection, viewChild } from '@angular/core';
import { bootstrapApplication } from '@angular/platform-browser';
import { injectAgent, provideAgent } from '@threadplane/angular';
import { ChatComponent, ɵChatNavigation, ɵprovideMeasuredHistory } from '@threadplane/angular/chat';
import { createSession, type LangGraphSession } from '@threadplane/langgraph';
import type { Message } from '@chat-ui-bench/contract';
import { ReplayTransport } from './replay-transport.js';
import { audit } from './rows.js';

@Component({
  selector: 'bench-app',
  imports: [ChatComponent, ɵChatNavigation],
  template: '<chat chatNavigation [agent]="agent" />',
})
class App {
  readonly agent = injectAgent<LangGraphSession>();
  readonly nav = viewChild.required(ɵChatNavigation);
}
const params = new URLSearchParams(location.search);
const renderer = params.get('renderer') ?? 'full';
const measured = renderer === 'measured',
  live = params.has('live');
const transport = new ReplayTransport();
const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
function host({ agent, nav }: App, destroy: () => void) {
  if (!['full', 'measured'].includes(renderer)) throw Error('Unknown renderer');
  let history: readonly Message[] | undefined;
  let operation = 'idle',
    failure: string | null = null;
  const transcript = () =>
    agent.messages().map(({ id, role, content, delivery }) => {
      if (typeof content !== 'string') throw Error('Unexpected structured content');
      return {
        id,
        role,
        text: content,
        phase: delivery.phase,
        outcome: delivery.phase === 'streaming' ? null : delivery.outcome,
      };
    });
  function checkpoint() {
    if (!history) throw Error('No replay history');
    const actual = transcript();
    const list = document.querySelector('chat chat-message-list');
    if (!list || (list.getAttribute('role') === 'list') !== measured) throw Error('Renderer mismatch');
    const rows = Array.from(list.querySelectorAll<HTMLElement>('chat-message'), (el) => ({
      id: el.dataset['messageId'] ?? '',
      role: el.dataset['role'] ?? '',
    }));
    audit(history, actual, rows, measured);
    return { count: actual.length, mounted: rows.length, last: actual.at(-1) };
  }
  return {
    renderer,
    agent,
    transcript,
    checkpoint,
    jump: (id: string, focus = false) => nav().scrollToMessage(id, { focus }),
    async loadMatrixHistory(messages: readonly Message[]) {
      if (live || history) throw Error('Use a fresh replay page');
      await agent.stop();
      history = messages;
      const id = 'benchmark-' + crypto.randomUUID();
      transport.loadHistory(id, history);
      agent.switchThread(id);
      const deadline = performance.now() + 120000;
      while (agent.isThreadLoading() || agent.messages().length !== history.length) {
        if (agent.error() || performance.now() > deadline)
          throw Error('History setup failed ' + agent.error());
        await frame();
      }
      await frame();
      await frame();
      return checkpoint();
    },
    connectMatrixReplay(url: string) {
      if (!history || operation !== 'idle') throw Error('Replay not ready');
      transport.connect(url);
      operation = 'pending';
      const original = agent.submit(null);
      void original.then(
        () => {
          operation = 'fulfilled';
        },
        (e) => {
          failure = String(e);
          operation = 'rejected';
        }
      );
      return original;
    },
    readMatrixProgress() {
      const messages = agent.messages(),
        messageCount = messages.length;
      const last = history && messageCount > history.length ? messages.at(-1) : undefined;
      return {
        schema: 1,
        messageCount,
        responseId: last?.id ?? null,
        responseCharacters: typeof last?.content === 'string' ? last.content.length : null,
        running: agent.status() === 'running' || agent.isThreadLoading(),
        error: agent.error() ? String(agent.error()) : failure,
        operation: { kind: 'original-run-promise', status: operation },
      };
    },
    drainEvidence: () => transport.drainEvidence(),
    disposeMatrix() {
      transport.dispose();
      destroy();
    },
  };
}
bootstrapApplication(App, {
  providers: [
    provideZonelessChangeDetection(),
    ...(measured ? [ɵprovideMeasuredHistory()] : []),
    provideAgent({
      threadId: live ? params.get('thread') : null,
      createSession: async (context) =>
        createSession({
          ...context,
          assistantId: 'benchmark',
          telemetry: false,
          ...(live ? { apiUrl: location.origin + '/api', historyState: true } : { transport }),
        }),
    }),
  ],
})
  .then((app) =>
    Object.assign(window, { benchHost: host(app.components[0]!.instance as App, () => app.destroy()) })
  )
  .catch((e) => Object.assign(window, { benchSetupError: String(e) }));

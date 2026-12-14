import { QueryClient, QueryObserver } from '@tanstack/react-query';
import { expect, it } from 'vitest';
import { refreshAfterCommand } from './refresh';

it('never keeps a first load that started before the command committed', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const answers = [Promise.withResolvers<string>(), Promise.withResolvers<string>()];
  let calls = 0;
  const observer = new QueryObserver(client, { queryKey: ['warehouse', 'orders'], queryFn: () => answers[calls++]!.promise });
  const unsubscribe = observer.subscribe(() => undefined);
  expect(calls).toBe(1);

  const refreshed = refreshAfterCommand(client, ['warehouse']);
  answers[0]!.resolve('read before the commit');
  await new Promise((resolve) => setTimeout(resolve, 0));
  answers[1]!.resolve('read after the commit');
  await refreshed;

  expect(calls).toBe(2);
  expect(observer.getCurrentResult().data).toBe('read after the commit');
  unsubscribe();
  client.clear();
});

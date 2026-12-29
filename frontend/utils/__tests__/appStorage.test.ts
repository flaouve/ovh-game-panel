import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { clearAppCache } from '../appStorage.ts';

describe('clearAppCache', () => {
  it('removes all app-owned metrics and UI state keys from localStorage', () => {
    const store = new Map<string, string>();
    const original = (globalThis as { localStorage?: Storage }).localStorage;

    const mockStorage = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value);
      },
      removeItem: (key: string) => {
        store.delete(key);
      },
      clear: () => {
        store.clear();
      },
      key: (index: number) => Array.from(store.keys())[index] ?? null,
      get length() {
        return store.size;
      },
    } as Storage;

    (globalThis as { localStorage?: Storage }).localStorage = mockStorage;
    try {
      const expectedCleared = [
        'system_metrics_latest',
        'system_history_raw',
        'system_history_cpu',
        'system_history_ram',
        'system_history_disk',
        'system_history_network',
        'gp_visible_metrics',
        'gp_servers_view',
        'gp_filemanager_positions',
        'gp_console_height',
      ];

      for (const key of expectedCleared) {
        store.set(key, 'cached');
      }
      store.set('unrelated_key', 'keep');

      clearAppCache();

      for (const key of expectedCleared) {
        assert.equal(store.has(key), false, `Expected ${key} to be cleared`);
      }
      assert.equal(store.get('unrelated_key'), 'keep');
    } finally {
      if (original === undefined) {
        delete (globalThis as { localStorage?: Storage }).localStorage;
      } else {
        (globalThis as { localStorage?: Storage }).localStorage = original;
      }
    }
  });
});

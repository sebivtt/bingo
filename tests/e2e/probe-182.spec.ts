// Nur zur Probe (#182), wird im nächsten Commit wieder entfernt: rot beim ersten Versuch, grün beim Wiederholen.
import { expect, test } from '@playwright/test';

test('Probe: dieser Test ist beim ersten Versuch absichtlich rot', () => {
  expect(process.env.GITHUB_RUN_ATTEMPT).toBe('2');
});

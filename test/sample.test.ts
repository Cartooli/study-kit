import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseText } from '../src/engine/extract.ts';
import { generate } from '../src/engine/generate.ts';
import { SAMPLE_TEXT } from '../src/sample.ts';
import { ITEM_TYPES } from '../src/types.ts';

// The home page shows a flashcard "from the sample reading". It has to be a card the engine really makes.
test('sample reading makes a full study set, including the card the home page shows', () => {
  const blocks = parseText(SAMPLE_TEXT);
  const r = generate(blocks, { types: ITEM_TYPES, count: 'auto', difficulty: 'recall' }, 1, 'src', 'i');
  const shown = r.items.filter(i => i.status === 'active');
  assert.ok(shown.length >= 10, `only ${shown.length} items`);
  const flash = shown.filter(i => i.payload.t === 'flash').map(i => i.payload as { front: string; back: string });
  assert.ok(
    flash.some(f => f.front === 'Condensation' && f.back === 'The change from water vapor back into tiny liquid droplets'),
    `home example card not generated. Flashcards: ${JSON.stringify(flash)}`,
  );
  // Heading cards read as a question and answer, so the sample's headings are written to make sense as a card front.
  for (const f of flash) assert.ok(f.front.length <= 40, `long front: ${f.front}`);
  console.log(JSON.stringify(shown.map(i => [i.type, i.payload])));
});

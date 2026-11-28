import test from 'node:test';
import assert from 'node:assert/strict';
import { matchAllergies } from '../src/engine/allergies.js';
import { sniffType, cleanName } from '../src/lib/files.js';

const allergies = [
  { medicine: 'Penicillin', severity: 'life-threatening' },
  { medicine: 'Brufen', severity: 'moderate' },
  { medicine: 'Sulfa drugs', ingredient: 'sulfamethoxazole', severity: 'severe' },
];

test('allergy: same ingredient under a brand name is caught', () => {
  const m = matchAllergies('Ibuprofen 400 mg', allergies);
  assert.equal(m.length, 1);
  assert.equal(m[0].medicine, 'Brufen');
});

test('allergy: medicine family is caught (penicillin -> amoxicillin, sulfa -> Septran)', () => {
  assert.equal(matchAllergies('Amoxicillin 500', allergies)[0].medicine, 'Penicillin');
  assert.equal(matchAllergies('Augmentin 625', allergies)[0].medicine, 'Penicillin');
  assert.equal(matchAllergies('Septran DS', allergies)[0].medicine, 'Sulfa drugs');
});

test('allergy: unrelated medicines are not flagged', () => {
  for (const m of ['Metformin', 'Telmisartan', 'Moxifloxacin', 'Atorvastatin', 'Glimepiride']) assert.deepEqual(matchAllergies(m, allergies), [], m);
});

test('allergy: most dangerous match comes first', () => {
  const m = matchAllergies('Brufen', [{ medicine: 'Ibuprofen', severity: 'mild' }, { medicine: 'Diclofenac', severity: 'severe' }]);
  assert.equal(m[0].severity, 'severe');
});

test('files: type comes from the bytes, not the name', () => {
  assert.equal(sniffType(Buffer.from('%PDF-1.7\n%âãÏÓ\n1 0 obj')).mime, 'application/pdf');
  assert.equal(sniffType(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13])).mime, 'image/png');
  assert.equal(sniffType(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70, 0, 1])).mime, 'image/jpeg');
  assert.equal(sniffType(Buffer.from('<script>alert(1)</script>')), null);
  assert.equal(sniffType(Buffer.from('MZ\x90\x00 an exe file')), null);
});

test('files: names are cleaned and get the real extension', () => {
  assert.equal(cleanName('../../etc/passwd', 'pdf'), '.._.._etc_passwd.pdf');
  assert.equal(cleanName('Blood test.exe', 'png'), 'Blood test.png');
  assert.equal(cleanName('', 'jpg'), 'document.jpg');
});

import { parseJsonReply } from '../src/lib/ai.js';
test('ai: JSON is pulled out of a model reply, even inside prose or code fences', () => {
  assert.deepEqual(parseJsonReply('```json\n{"medicines":[{"name":"Rosuvastatin"}]}\n```'), { medicines: [{ name: 'Rosuvastatin' }] });
  assert.deepEqual(parseJsonReply('Here you go: ["Vildagliptin","Omeprazole"] Thanks'), ['Vildagliptin', 'Omeprazole']);
  assert.equal(parseJsonReply('I could not read the photo.'), null);
});

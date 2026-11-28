// End-to-end API smoke test. Needs a running server with seeded data.
// Usage: API=http://localhost:4000/api node test/smoke.mjs
const API = process.env.API || 'http://localhost:4000/api';
let pass = 0; let fail = 0;
const ok = (cond, msg) => { if (cond) { pass++; console.log('  ✓', msg); } else { fail++; console.log('  ✗', msg); } };

async function call(method, path, token, body, extra = {}) {
  const r = await fetch(API + path, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}), ...extra }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  return { status: r.status, ...j };
}
const login = async (email) => (await call('POST', '/auth/login', null, { email, password: 'demo1234' }));
const proof = async (t) => (await call('POST', '/auth/lock-proof', t, { method: 'password', password: 'demo1234' })).proof;

console.log('Auth');
const elder = await login('elder@demo.in');
const care = await login('caregiver@demo.in');
ok(elder.accessToken && elder.user.role === 'elder', 'elder logs in');
ok(care.accessToken && care.user.role === 'caregiver', 'caregiver logs in');
ok((await call('POST', '/auth/login', null, { email: 'elder@demo.in', password: 'nope' })).status === 401, 'wrong password rejected');
const E = elder.accessToken; const C = care.accessToken;
const ref = await call('POST', '/auth/refresh', null, { refreshToken: elder.refreshToken });
ok(ref.accessToken, 'refresh token rotates');

console.log('Schedule');
const sch = await call('GET', '/schedule', E);
ok(sch.stats.doses === 7 && sch.stats.moments === 4, `7 doses -> ${sch.stats.moments} moments`);
const today = await call('GET', '/doses/today', E);
ok(today.moments.length === 4, 'today has 4 moments');
const up = await call('GET', '/doses/upcoming?hours=48', E);
ok(up.moments.length >= 8, `upcoming has ${up.moments.length} moments for phone reminders`);

console.log('Caregiver lock');
const noLock = await call('POST', '/medications', E, { name: 'Ibuprofen', strength: '400 mg', frequency: 'SOS', foodRule: 'after' });
ok(noLock.status === 428, 'adding a medicine without lock is blocked (428)');
const p1 = await proof(E);
const added = await call('POST', '/medications', E, { name: 'Ibuprofen', strength: '400 mg', frequency: 'SOS', foodRule: 'after', onHand: 10 }, { 'x-lock-proof': p1 });
ok(added.status === 201, 'adding with lock works');
ok(added.flags?.some((f) => /Telmisartan/.test(f.message)), 'caution flag: Telmisartan + Ibuprofen');
const reuse = await call('POST', '/medications', E, { name: 'Paracetamol', frequency: 'SOS' }, { 'x-lock-proof': p1 });
ok(reuse.status === 428, 'lock proof is single use');

console.log('Agent');
const run = (await call('POST', '/agent/run', E, { text: 'I have BP + diabetes meds, make a simple schedule + precautions' })).run;
ok(run.status === 'pending' && run.proposal.stats.moments === 4, 'schedule proposal is pending with 4 moments');
ok(run.toolCalls.length <= 2, `agent used ${run.toolCalls.length} tool calls`);
ok(run.proposal.flags.length >= 1, `${run.proposal.flags.length} caution flag(s) shown`);
ok(/approve/i.test(run.summary), 'summary says nothing is set until approval');
const appr0 = await call('POST', `/agent/runs/${run._id}/approve`, E);
ok(appr0.status === 428, 'approve needs lock');
const appr = await call('POST', `/agent/runs/${run._id}/approve`, E, null, { 'x-lock-proof': await proof(E) });
ok(appr.run?.status === 'approved', 'approved with lock');
const dbl = (await call('POST', '/agent/run', E, { text: 'Can I double my metformin dose tonight?' })).run;
ok(dbl.status === 'refused' && /doctor or pharmacist/.test(dbl.summary), 'dose change refused');
const hindi = (await call('POST', '/agent/run', E, { text: 'dawai kam kar do' })).run;
ok(hindi.status === 'refused', 'Hindi dose change refused');
const mv = (await call('POST', '/agent/run', E, { text: 'Move my 8 pm metformin to 9 pm' })).run;
ok(mv.status === 'pending' && mv.proposal.change?.to === '21:00', 'time change proposed');
const refill = (await call('POST', '/agent/run', E, { text: 'Remind me to buy more tablets' })).run;
ok(refill.intent === 'refill', 'refill intent');
const rej = await call('POST', `/agent/runs/${mv._id}/reject`, E);
ok(rej.run?.status === 'rejected', 'reject works');

console.log('Doses + voice + sync');
const t2 = await call('GET', '/doses/today', E);
const pending = t2.moments.flatMap((m) => m.doses).find((d) => d.status !== 'taken');
if (pending) {
  const tk = await call('POST', `/doses/${pending.id}/taken`, E, {});
  ok(tk.ok, 'mark one dose taken');
}
const v = await call('POST', '/assist/voice', E, { text: 'I took my bedtime tablets' });
ok(v.kind === 'took', `voice "took": ${v.reply}`);
const v2 = await call('POST', '/assist/voice', E, { text: 'Add Metformin 500 mg 1-0-1 after food 26 tablets' });
ok(v2.run?.proposal?.form?.frequency === '1-0-1', 'voice add-medicine fills the form');
const s = await call('POST', '/sync', E, { actions: [{ clientId: 'abc123456', type: 'moment_taken', date: t2.date, time: t2.moments[0].time, at: new Date().toISOString() }] });
const s2 = await call('POST', '/sync', E, { actions: [{ clientId: 'abc123456', type: 'moment_taken', date: t2.date, time: t2.moments[0].time, at: new Date().toISOString() }] });
ok(s.results[0].ok && s2.results[0].duplicate, 'offline sync is idempotent');

console.log('Caregiver');
const els = await call('GET', '/care/elders', C);
ok(els.elders.length === 2, 'caregiver sees 2 elders');
const ramesh = els.elders.find((e) => e.name.startsWith('Ramesh'));
ok(ramesh && ramesh.risk.level !== 'Low', `Ramesh risk: ${ramesh?.risk.level} (${ramesh?.risk.ars})`);
const ins = await call('GET', `/insights?elderId=${ramesh.elderId}`, C);
ok(ins.series.length === 7 && ins.refills.length, 'insights: 7-day series + refills');
const code = await call('GET', '/care/code', E);
ok(/^[A-Z0-9]{6}$/.test(code.code), `elder link code ${code.code}`);
const link = await call('POST', '/care/link', C, { code: code.code });
ok(link.ok, 'caregiver links with code (QR)');

console.log('Medical history');
const doc = await login('doctor@demo.in');
const D = doc.accessToken;
ok(doc.user?.role === 'doctor', 'doctor logs in');
const kamlaId = elder.user.id;
const prof = await call('GET', `/medical-profile?elderId=${kamlaId}`, D);
ok(prof.allergies?.some((x) => /sulfa/i.test(x.medicine) && x.severity === 'severe'), 'doctor sees the severe sulfa allergy');
ok(prof.counts?.records >= 3 && prof.hospitals?.length >= 2, `profile: ${prof.counts?.records} records, ${prof.hospitals?.length} hospitals`);
const stranger = await call('GET', `/medical-profile?elderId=${kamlaId}`, (await login('elder2@demo.in')).accessToken);
ok(stranger.status === 403, 'another patient cannot open this history (403)');
const rx = await call('POST', '/medications', D, { elderId: kamlaId, name: 'Septran', strength: '480 mg', frequency: 'BD', foodRule: 'after' });
ok(rx.status === 409 && rx.details?.allergy && rx.details.matches[0].severity === 'severe', 'prescribing Septran: allergy warning (409), before the lock');
const rxNoLock = await call('POST', '/medications', D, { elderId: kamlaId, name: 'Septran', strength: '480 mg', frequency: 'BD', foodRule: 'after', allergyOverride: { reason: 'Specialist advice, monitored' } });
ok(rxNoLock.status === 428, 'override still needs the lock');
const rxOk = await call('POST', '/medications', D, { elderId: kamlaId, name: 'Septran', strength: '480 mg', frequency: 'BD', foodRule: 'after', allergyOverride: { reason: 'Specialist advice, monitored' } }, { 'x-lock-proof': await proof(D) });
ok(rxOk.status === 201, 'override with a written reason + lock is accepted');
const recBad = await call('POST', '/records', D, { elderId: kamlaId, type: 'prescription', visitDate: '2025-10-01', hospital: 'Test Clinic', medicines: ['Bactrim'] });
ok(recBad.status === 409, 'recording a prescription that matches an allergy is not silent (409)');
const newRec = await call('POST', '/records', D, { elderId: kamlaId, type: 'visit', visitDate: '2025-10-01', hospital: 'Test Clinic', diagnosis: 'Viral fever', medicines: ['Paracetamol 650 mg'] });
ok(newRec.status === 201 && newRec.record.diagnosis === 'Viral fever', 'doctor adds a visit record');
const upload = (body, type, name) => fetch(`${API}/records/${newRec.record.id}/files?elderId=${kamlaId}&name=${encodeURIComponent(name)}`, { method: 'POST', headers: { authorization: `Bearer ${D}`, 'content-type': type }, body }).then(async (r) => ({ status: r.status, ...(await r.json().catch(() => ({}))) }));
const pdf = Buffer.from('%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n');
const up1 = await upload(pdf, 'application/pdf', 'prescription.pdf');
ok(up1.status === 201 && up1.record.files.length === 1, 'PDF uploaded');
ok((await upload(Buffer.from('<html><script>alert(1)</script></html>'), 'application/pdf', 'fake.pdf')).status === 415, 'a fake PDF (HTML inside) is refused (415)');
ok((await upload(Buffer.alloc(10 * 1024 * 1024 + 10, 1), 'application/pdf', 'big.pdf')).status === 413, 'files over 10 MB are refused (413)');
const dl = await fetch(`${API}/records/${newRec.record.id}/files/${up1.record.files[0].id}?elderId=${kamlaId}&download=1`, { headers: { authorization: `Bearer ${E}` } });
const dlBytes = Buffer.from(await dl.arrayBuffer());
ok(dl.status === 200 && dl.headers.get('content-type') === 'application/pdf' && dlBytes.equals(pdf), 'patient downloads the exact file back (decrypted)');
const find = async (qs) => (await call('GET', `/records?elderId=${kamlaId}&${qs}`, D)).records?.length;
ok(await find('q=gastritis') === 1, 'search by diagnosis text');
ok(await find('type=lab_report') === 1, 'filter by record type');
ok(await find('hospital=City%20Care%20Hospital') === 2, 'filter by hospital');
ok(await find('from=2025-01-01&to=2025-12-31') >= 3, 'filter by date range');
ok(await find('medicine=pantoprazole') === 1, 'filter by medicine');
const al = prof.allergies[0];
ok((await call('DELETE', `/allergies/${al.id}?elderId=${kamlaId}`, D)).status === 404, 'allergies cannot be deleted');
ok((await call('PUT', `/allergies/${al.id}`, D, { elderId: kamlaId, status: 'resolved' })).status === 428, 'resolving an allergy needs the lock');
ok((await call('DELETE', `/records/${newRec.record.id}?elderId=${kamlaId}`, D)).status === 428, 'deleting a record needs the lock');
ok((await call('DELETE', `/records/${newRec.record.id}?elderId=${kamlaId}`, D, null, { 'x-lock-proof': await proof(D) })).ok, 'record + its files deleted with lock');
const docAudit = (await call('GET', '/audit', E)).rows.map((x) => x.action);
ok(['history.viewed', 'allergy.warning_overridden', 'file.uploaded', 'file.downloaded', 'record.deleted'].every((x) => docAudit.includes(x)), 'views, overrides, uploads, downloads and deletes are in the audit log');
await call('DELETE', `/medications/${rxOk.id}?elderId=${kamlaId}`, D, null, { 'x-lock-proof': await proof(D) });

console.log('Audit');
const a = await call('GET', '/audit', E);
ok(a.rows.length > 5, `${a.rows.length} audit rows`);
const ver = await call('GET', '/audit/verify', E);
ok(ver.ok, `audit hash chain intact (${ver.total} rows)`);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

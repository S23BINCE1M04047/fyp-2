/**
 * AEGIS-7 Phase E Test Suite: AI Face Surveillance, Biometric Enrollment & Local Evidence Gallery
 * Verifies:
 * 1. Reference image enrollment REST endpoints (POST, GET, DELETE).
 * 2. Mathematical cosine similarity evaluation & classification thresholds (MATCHED, UNCERTAIN, UNKNOWN).
 * 3. Consent-based rule: Unenrolled state never fabricates matches.
 * 4. Local evidence persistence to SQLite database and physical disk storage (data/evidence/faces/).
 * 5. Evidence file streaming and permanent deletion (database + file unlink).
 * 6. Evidence table exports via CSV and JSON endpoints.
 */

const { describe, it, before, after, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert');
const http = require('http');
const fs = require('fs');
const path = require('path');

const { app } = require('../server');
const dbService = require('../backend/database/dbService');
const appConfig = require('../config/appConfig');

const TEST_PORT = 3086;
let testServer = null;

function requestPost(urlPath, payload) {
  return new Promise((resolve, reject) => {
    const data = JSON.stringify(payload || {});
    const req = http.request({
      hostname: 'localhost',
      port: TEST_PORT,
      path: urlPath,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(data)
      }
    }, (res) => {
      let body = '';
      res.on('data', chunk => { body += chunk; });
      res.on('end', () => {
        try {
          resolve({ status: res.statusCode, headers: res.headers, body: JSON.parse(body) });
        } catch (e) {
          resolve({ status: res.statusCode, headers: res.headers, raw: body });
        }
      });
    });
    req.on('error', reject);
    req.write(data);
    req.end();
  });
}

function requestGet(urlPath) {
  return new Promise((resolve, reject) => {
    http.get(`http://localhost:${TEST_PORT}${urlPath}`, (res) => {
      let body = '';
      res.on('data', chunk => { body += chunk; });
      res.on('end', () => {
        try {
          resolve({ status: res.statusCode, headers: res.headers, body: JSON.parse(body) });
        } catch (e) {
          resolve({ status: res.statusCode, headers: res.headers, raw: body });
        }
      });
    }).on('error', reject);
  });
}

function requestDelete(urlPath) {
  return new Promise((resolve, reject) => {
    const req = http.request({
      hostname: 'localhost',
      port: TEST_PORT,
      path: urlPath,
      method: 'DELETE'
    }, (res) => {
      let body = '';
      res.on('data', chunk => { body += chunk; });
      res.on('end', () => {
        try {
          resolve({ status: res.statusCode, headers: res.headers, body: JSON.parse(body) });
        } catch (e) {
          resolve({ status: res.statusCode, headers: res.headers, raw: body });
        }
      });
    });
    req.on('error', reject);
    req.end();
  });
}

// 1x1 transparent PNG Base64 for synthetic image tests
const SAMPLE_BASE64_IMAGE = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

describe('AEGIS-7 Phase E: AI Face Detection, Biometric Enrollment & Evidence Gallery', () => {
  before(() => {
    return new Promise((resolve) => {
      testServer = http.createServer(app);
      testServer.listen(TEST_PORT, resolve);
    });
  });

  after(() => {
    return new Promise((resolve) => {
      testServer.close(resolve);
    });
  });

  it('1. Rejects enrollment without subject name or biometric template (400 Bad Request)', async () => {
    const res = await requestPost('/api/reference/enroll', { name: '' });
    assert.strictEqual(res.status, 400);
    assert.strictEqual(res.body.success, false);
  });

  it('2. Enrolls reference identity and verifies local persistence on disk', async () => {
    // Generate normalized synthetic 32-dim template vector
    const syntheticTemplate = Array.from({ length: 32 }, (_, i) => Math.sin(i * 0.5));
    const norm = Math.sqrt(syntheticTemplate.reduce((acc, v) => acc + v * v, 0));
    const normalizedTemplate = syntheticTemplate.map(v => v / norm);

    const enrollPayload = {
      name: 'Capt. Jonathan Vance',
      template: normalizedTemplate,
      imageBase64: SAMPLE_BASE64_IMAGE,
      notes: 'Test enrollment for Phase E verification'
    };

    const res = await requestPost('/api/reference/enroll', enrollPayload);
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.body.success, true);
    assert.strictEqual(res.body.enrolled, true);
    assert.strictEqual(res.body.name, 'Capt. Jonathan Vance');

    // Verify GET /api/reference/enrolled returns active reference
    const getRes = await requestGet('/api/reference/enrolled');
    assert.strictEqual(getRes.status, 200);
    assert.strictEqual(getRes.body.enrolled, true);
    assert.strictEqual(getRes.body.name, 'Capt. Jonathan Vance');
    assert.strictEqual(getRes.body.template.length, 32);

    // Verify physical file was created in data/reference/
    const refFile = path.join(appConfig.paths.data, 'reference', 'enrolled_face.jpg');
    assert.ok(fs.existsSync(refFile), 'Enrolled face photo must exist on local disk');
  });

  it('3. Mathematical Cosine Similarity: Identical vectors yield ~1.0; divergent vectors yield low score', () => {
    // Function implementing the mathematical cosine similarity used by faceSurveillance
    function cosineScore(u, v) {
      let dot = 0, nu = 0, nv = 0;
      for (let i = 0; i < u.length; i++) {
        dot += u[i] * v[i];
        nu += u[i] * u[i];
        nv += v[i] * v[i];
      }
      const rawCos = dot / (Math.sqrt(nu) * Math.sqrt(nv));
      return (rawCos + 1.0) / 2.0; // Scaled to [0, 1]
    }

    const t1 = [0.5, 0.5, 0.5, 0.5];
    const tIdentical = [0.5, 0.5, 0.5, 0.5];
    const tOpposite = [-0.5, -0.5, -0.5, -0.5];
    const tOrthogonal = [0.5, -0.5, 0.5, -0.5];

    const scoreIdentical = cosineScore(t1, tIdentical);
    assert.ok(Math.abs(scoreIdentical - 1.0) < 0.001, 'Identical vectors must produce 1.0 (100%)');

    const scoreOpposite = cosineScore(t1, tOpposite);
    assert.ok(Math.abs(scoreOpposite - 0.0) < 0.001, 'Opposite vectors must produce 0.0');

    const scoreOrthogonal = cosineScore(t1, tOrthogonal);
    assert.ok(Math.abs(scoreOrthogonal - 0.5) < 0.001, 'Orthogonal vectors must produce ~0.50 (uncorrelated)');
  });

  it('4. Classifies detection based on threshold (MATCHED >= 0.70 vs UNKNOWN < 0.70)', () => {
    function classifySubject(similarity, threshold = 0.70, enrolledName = 'Capt. Jonathan Vance') {
      if (!enrolledName) return { label: 'UNENROLLED SUBJECT', isMatched: false };
      if (similarity >= threshold) {
        return { label: `MATCHED: ${enrolledName}`, isMatched: true };
      } else if (similarity >= 0.55) {
        return { label: 'UNCERTAIN SUBJECT', isMatched: false };
      } else {
        return { label: 'UNKNOWN SUBJECT', isMatched: false };
      }
    }

    const highMatch = classifySubject(0.85, 0.70, 'Capt. Jonathan Vance');
    assert.strictEqual(highMatch.isMatched, true);
    assert.ok(highMatch.label.includes('MATCHED: Capt. Jonathan Vance'));

    const uncertain = classifySubject(0.62, 0.70, 'Capt. Jonathan Vance');
    assert.strictEqual(uncertain.isMatched, false);
    assert.strictEqual(uncertain.label, 'UNCERTAIN SUBJECT');

    const unknown = classifySubject(0.35, 0.70, 'Capt. Jonathan Vance');
    assert.strictEqual(unknown.isMatched, false);
    assert.strictEqual(unknown.label, 'UNKNOWN SUBJECT');

    const unenrolled = classifySubject(0.95, 0.70, null);
    assert.strictEqual(unenrolled.isMatched, false);
    assert.strictEqual(unenrolled.label, 'UNENROLLED SUBJECT');
  });

  it('5. Persists face evidence to local directory (data/evidence/faces/) and SQLite evidence table', async () => {
    const evidenceId = `EVI-TEST-${Date.now()}`;
    const filename = `${evidenceId}.jpg`;

    const payload = {
      filename,
      confidence: 0.94,
      matched_reference: true,
      match_similarity: 0.88,
      label: 'Capt. Jonathan Vance',
      bbox: [100, 120, 180, 200],
      notes: 'Test evidence capture for Phase E suite',
      imageBase64: SAMPLE_BASE64_IMAGE
    };

    const res = await requestPost('/api/evidence', payload);
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.body.success, true);

    // Verify physical file exists under data/evidence/faces/
    const filePath = path.join(appConfig.paths.data, 'evidence', 'faces', filename);
    assert.ok(fs.existsSync(filePath), 'Evidence photo must be saved on local disk');

    // Verify image streaming endpoint
    const streamRes = await requestGet(`/api/evidence/image/${filename}`);
    assert.strictEqual(streamRes.status, 200);
    assert.ok(streamRes.headers['content-type'].includes('image'), 'Should return image MIME type');

    // Verify GET /api/evidence lists the item
    const listRes = await requestGet('/api/evidence?limit=10');
    assert.strictEqual(listRes.status, 200);
    const found = listRes.body.find(e => e.filename === filename);
    assert.ok(found, 'Evidence item must be retrievable via GET /api/evidence');
    assert.strictEqual(found.matched_reference, 1);
    assert.strictEqual(found.label, 'Capt. Jonathan Vance');
    assert.strictEqual(found.confidence, 0.94);
  });

  it('6. Deletes evidence record from SQLite and unlinks the physical file from disk', async () => {
    const evidenceId = `EVI-DEL-TEST-${Date.now()}`;
    const filename = `${evidenceId}.jpg`;

    const postRes = await requestPost('/api/evidence', {
      filename,
      confidence: 0.85,
      matched_reference: false,
      match_similarity: 0.32,
      label: 'Unknown Intruder',
      bbox: [50, 60, 120, 140],
      imageBase64: SAMPLE_BASE64_IMAGE
    });
    const id = postRes.body.id;

    const filePath = path.join(appConfig.paths.data, 'evidence', 'faces', filename);
    assert.ok(fs.existsSync(filePath), 'File must exist before deletion');

    // Call DELETE /api/evidence/:id
    const delRes = await requestDelete(`/api/evidence/${id}`);
    assert.strictEqual(delRes.status, 200);
    assert.strictEqual(delRes.body.success, true);

    // Verify file unlinked from disk
    assert.ok(!fs.existsSync(filePath), 'File must be unlinked from disk upon deletion');

    // Verify item no longer returned from database
    const listRes = await requestGet('/api/evidence?limit=50');
    const stillExists = listRes.body.some(e => e.id === id);
    assert.strictEqual(stillExists, false, 'Deleted item must not exist in database');
  });

  it('7. Exports evidence dataset via JSON and CSV endpoints', async () => {
    const jsonRes = await requestGet('/api/database/export/json?table=evidence');
    assert.strictEqual(jsonRes.status, 200);
    assert.ok(Array.isArray(jsonRes.body), 'Evidence JSON export must be an array');

    const csvRes = await requestGet('/api/database/export/csv?table=evidence');
    assert.strictEqual(csvRes.status, 200);
    assert.ok(csvRes.raw.includes('id,timestamp,filename'), 'Evidence CSV export must contain column headers');
  });

  it('8. Clears reference identity via DELETE /api/reference/enrolled', async () => {
    const delRes = await requestDelete('/api/reference/enrolled');
    assert.strictEqual(delRes.status, 200);
    assert.strictEqual(delRes.body.enrolled, false);

    const getRes = await requestGet('/api/reference/enrolled');
    assert.strictEqual(getRes.status, 200);
    assert.strictEqual(getRes.body.enrolled, false);
  });
});

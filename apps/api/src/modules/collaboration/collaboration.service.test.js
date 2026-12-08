import assert from 'node:assert/strict';
import test from 'node:test';
import { initStore, store } from '../../lib/store.js';
import { createCollaborationSchema } from './collaboration.schema.js';
import {
  createCollaboration,
  listCollaborations,
  updateCollaborationStatus,
} from './collaboration.service.js';

await initStore();

test('createCollaboration creates proposed entry, deduplicates partners, and strips self', async () => {
  const parsed = createCollaborationSchema.safeParse({
    title: 'Paket Bundling Nusantara',
    description: 'Menggabungkan keripik singkong dan kopi Gayo untuk hampers.',
    type: 'bundle',
    partnerIds: ['user_merchant_01', 'mrc_05', 'mrc_05'],
    targetNote: 'Target 40 paket',
  });
  assert.equal(parsed.success, true);

  const created = await createCollaboration(
    { id: 'user_merchant_01', role: 'merchant' },
    parsed.data
  );

  assert.equal(created.status, 'proposed');
  assert.equal(created.initiatorId, 'user_merchant_01');
  assert.deepEqual(created.partnerIds, ['mrc_05']);
  assert.equal(created.initiator.businessName, 'Dapur Singkong Bu Siti');
  assert.equal(created.partners.length, 1);
  assert.equal(created.partners[0].id, 'mrc_05');

  const all = await listCollaborations({ scope: 'all' });
  assert.equal(all.some((c) => c.id === created.id), true);
});

test('createCollaboration rejects unknown partner ID with 400', async () => {
  await assert.rejects(
    () =>
      createCollaboration(
        { id: 'user_merchant_01', role: 'merchant' },
        {
          title: 'Ajakan Gagal',
          description: 'Mencoba partner yang tidak ada di store.',
          type: 'supply',
          partnerIds: ['merchant_tidak_ada'],
        }
      ),
    (err) => err.status === 400
  );
});

test('updateCollaborationStatus allows participant or curator and blocks unrelated merchant', async () => {
  const collab = await store.collaborations().create({
    title: 'Kolaborasi Uji Status',
    description: 'Pengadaan kemasan bersama.',
    type: 'procurement',
    initiatorId: 'user_merchant_01',
    partnerIds: ['mrc_02'],
    status: 'proposed',
  });

  await assert.rejects(
    () =>
      updateCollaborationStatus(
        collab.id,
        { id: 'mrc_06', role: 'merchant' },
        'active'
      ),
    (err) => err.status === 403
  );

  const activated = await updateCollaborationStatus(
    collab.id,
    { id: 'mrc_02', role: 'merchant' },
    'active'
  );
  assert.equal(activated.status, 'active');

  const completed = await updateCollaborationStatus(
    collab.id,
    { id: 'user_curator_01', role: 'curator' },
    'completed'
  );
  assert.equal(completed.status, 'completed');
});

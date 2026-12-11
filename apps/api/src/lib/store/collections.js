import { nanoid } from 'nanoid';

export function createMemoryCollection(memory, name) {
  return {
    async getAll() {
      return Array.from(memory[name].values());
    },
    async getById(id) {
      return memory[name].get(id) || null;
    },
    async getByIdWithVersion(id) {
      const data = memory[name].get(id);
      return data ? { data, updateTime: data.updatedAt } : null;
    },
    async find(predicate) {
      return Array.from(memory[name].values()).filter(predicate);
    },
    async findOne(predicate) {
      return Array.from(memory[name].values()).find(predicate) || null;
    },
    async create(data) {
      const id = data.id || nanoid(12);
      const doc = {
        ...data,
        id,
        createdAt: data.createdAt || new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      memory[name].set(id, doc);
      return doc;
    },
    async update(id, patch) {
      const existing = memory[name].get(id);
      if (!existing) return null;
      const updated = { ...existing, ...patch, id, updatedAt: new Date().toISOString() };
      memory[name].set(id, updated);
      return updated;
    },
    async remove(id) {
      return memory[name].delete(id);
    },
    async clear() {
      memory[name].clear();
    },
  };
}
// ─── Firestore collection helper ────────────────────────────────────
export function createFirestoreCollection(db, name) {
  return {
    async getAll() {
      const snap = await db.collection(name).get();
      return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    },
    async getById(id) {
      const doc = await db.collection(name).doc(id).get();
      return doc.exists ? { id: doc.id, ...doc.data() } : null;
    },
    async getByIdWithVersion(id) {
      const doc = await db.collection(name).doc(id).get();
      return doc.exists
        ? { data: { id: doc.id, ...doc.data() }, updateTime: doc.updateTime.toDate().toISOString() }
        : null;
    },
    async find(predicate) {
      const all = await this.getAll();
      return all.filter(predicate);
    },
    async findOne(predicate) {
      const all = await this.getAll();
      return all.find(predicate) || null;
    },
    async create(data) {
      const id = data.id || nanoid(12);
      const doc = {
        ...data,
        id,
        createdAt: data.createdAt || new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      await db.collection(name).doc(id).set(doc);
      return doc;
    },
    async update(id, patch) {
      const ref = db.collection(name).doc(id);
      const existing = await ref.get();
      if (!existing.exists) return null;
      const updated = { ...existing.data(), ...patch, id, updatedAt: new Date().toISOString() };
      await ref.set(updated);
      return updated;
    },
    async remove(id) {
      await db.collection(name).doc(id).delete();
      return true;
    },
    async clear() {
      const snap = await db.collection(name).get();
      const batch = db.batch();
      snap.docs.forEach((d) => batch.delete(d.ref));
      await batch.commit();
    },
  };
}

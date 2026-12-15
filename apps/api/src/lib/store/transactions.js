import {
  commitFirestoreRestMarketplacePayment,
  commitFirestoreRestMarketplaceRelease,
  commitFirestoreRestMarketplaceReservation,
  commitFirestoreRestProductDelete,
  commitFirestoreRestProductUpdate,
  commitFirestoreRestPosSale,
} from '../firestore-rest.js';

export function createStoreTransactions({ getMode, memory, getDb, col }) {
  return {
    async completePosSale({ stockUpdates, order, cashflows }) {
      if (getMode() === 'memory') {
        for (const update of stockUpdates) {
          const product = memory.products.get(update.id);
          if (
            !product ||
            product.merchantId !== order.data.merchantId ||
            product.stock !== update.expectedStock ||
            (product.reservedStock || 0) > product.stock - update.quantity ||
            product.updatedAt !== update.expectedUpdateTime
          ) {
            const error = new Error('Stok berubah. Muat ulang produk lalu coba transaksi lagi.');
            error.status = 409;
            throw error;
          }
        }

        for (const update of stockUpdates) {
          const product = memory.products.get(update.id);
          memory.products.set(update.id, {
            ...product,
            stock: update.stock,
            updatedAt: update.updatedAt,
          });
        }
        memory.orders.set(order.data.id, order.data);
        for (const cashflow of cashflows) {
          memory.cashflows.set(cashflow.data.id, cashflow.data);
        }
        return order.data;
      }

      if (getMode() === 'firestore-rest') {
        await commitFirestoreRestPosSale({ stockUpdates, order, cashflows });
        return order.data;
      }

      const db = getDb();
      await db.runTransaction(async (transaction) => {
        const refs = stockUpdates.map((update) => db.collection('products').doc(update.id));
        const snapshots = await Promise.all(refs.map((ref) => transaction.get(ref)));
        snapshots.forEach((snapshot, index) => {
          const update = stockUpdates[index];
          const data = snapshot.data();
          const updateTime = snapshot.updateTime?.toDate().toISOString();
          if (
            !snapshot.exists ||
            data.merchantId !== order.data.merchantId ||
            data.stock !== update.expectedStock ||
            (data.reservedStock || 0) > data.stock - update.quantity ||
            updateTime !== update.expectedUpdateTime
          ) {
            const error = new Error('Stok berubah. Muat ulang produk lalu coba transaksi lagi.');
            error.status = 409;
            throw error;
          }
        });

        stockUpdates.forEach((update, index) => {
          transaction.update(refs[index], { stock: update.stock, updatedAt: update.updatedAt });
        });
        transaction.create(db.collection('orders').doc(order.data.id), order.data);
        cashflows.forEach((cashflow) => {
          transaction.create(db.collection('cashflows').doc(cashflow.data.id), cashflow.data);
        });
      });
      return order.data;
    },
    async reserveMarketplaceOrder({ reservations, order }) {
      if (getMode() === 'memory') {
        for (const reservation of reservations) {
          const product = memory.products.get(reservation.id);
          if (
            !product ||
            product.stock !== reservation.expectedStock ||
            (product.reservedStock || 0) !== reservation.expectedReservedStock ||
            product.updatedAt !== reservation.expectedUpdateTime
          ) {
            const error = new Error('Stok berubah. Muat ulang produk lalu coba lagi.');
            error.status = 409;
            throw error;
          }
        }
        for (const reservation of reservations) {
          const product = memory.products.get(reservation.id);
          memory.products.set(reservation.id, {
            ...product,
            reservedStock: (product.reservedStock || 0) + reservation.quantity,
            updatedAt: reservation.updatedAt,
          });
        }
        memory.orders.set(order.data.id, order.data);
        return order.data;
      }

      if (getMode() === 'firestore-rest') {
        await commitFirestoreRestMarketplaceReservation({ reservations, order });
        return order.data;
      }

      const db = getDb();
      await db.runTransaction(async (transaction) => {
        const refs = reservations.map((reservation) =>
          db.collection('products').doc(reservation.id)
        );
        const snapshots = await Promise.all(refs.map((ref) => transaction.get(ref)));
        snapshots.forEach((snapshot, index) => {
          const reservation = reservations[index];
          const product = snapshot.data();
          if (
            !snapshot.exists ||
            product.stock !== reservation.expectedStock ||
            (product.reservedStock || 0) !== reservation.expectedReservedStock ||
            snapshot.updateTime?.toDate().toISOString() !== reservation.expectedUpdateTime
          ) {
            const error = new Error('Stok berubah. Muat ulang produk lalu coba lagi.');
            error.status = 409;
            throw error;
          }
        });
        reservations.forEach((reservation, index) => {
          transaction.update(refs[index], {
            reservedStock: reservation.expectedReservedStock + reservation.quantity,
            updatedAt: reservation.updatedAt,
          });
        });
        transaction.create(db.collection('orders').doc(order.data.id), order.data);
      });
      return order.data;
    },
    async settleMarketplaceOrder({ order, stockUpdates, cashflows }) {
      if (getMode() === 'memory') {
        const currentOrder = memory.orders.get(order.id);
        if (
          !currentOrder ||
          currentOrder.paymentStatus !== 'pending' ||
          currentOrder.updatedAt !== order.expectedUpdateTime
        ) {
          const error = new Error('Status order berubah. Muat ulang lalu coba lagi.');
          error.status = 409;
          throw error;
        }
        for (const update of stockUpdates) {
          const product = memory.products.get(update.id);
          if (
            !product ||
            product.stock !== update.expectedStock ||
            (product.reservedStock || 0) !== update.expectedReservedStock ||
            product.updatedAt !== update.expectedUpdateTime
          ) {
            const error = new Error('Stok berubah. Muat ulang produk lalu coba lagi.');
            error.status = 409;
            throw error;
          }
        }
        for (const update of stockUpdates) {
          const product = memory.products.get(update.id);
          memory.products.set(update.id, {
            ...product,
            stock: product.stock - update.quantity,
            reservedStock: (product.reservedStock || 0) - update.quantity,
            updatedAt: order.data.updatedAt,
          });
        }
        memory.orders.set(order.id, {
          ...currentOrder,
          ...order.data,
          updatedAt: order.data.updatedAt,
        });
        for (const cashflow of cashflows) memory.cashflows.set(cashflow.data.id, cashflow.data);
        return memory.orders.get(order.id);
      }

      if (getMode() === 'firestore-rest') {
        await commitFirestoreRestMarketplacePayment({ order, stockUpdates, cashflows });
        return order.data;
      }

      const db = getDb();
      await db.runTransaction(async (transaction) => {
        const orderRef = db.collection('orders').doc(order.id);
        const productRefs = stockUpdates.map((update) =>
          db.collection('products').doc(update.id)
        );
        const orderSnapshot = await transaction.get(orderRef);
        const productSnapshots = await Promise.all(
          productRefs.map((ref) => transaction.get(ref))
        );
        if (
          !orderSnapshot.exists ||
          orderSnapshot.data().paymentStatus !== 'pending' ||
          orderSnapshot.updateTime?.toDate().toISOString() !== order.expectedUpdateTime
        ) {
          const error = new Error('Status order berubah. Muat ulang lalu coba lagi.');
          error.status = 409;
          throw error;
        }
        productSnapshots.forEach((snapshot, index) => {
          const update = stockUpdates[index];
          const product = snapshot.data();
          if (
            !snapshot.exists ||
            product.stock !== update.expectedStock ||
            (product.reservedStock || 0) !== update.expectedReservedStock ||
            snapshot.updateTime?.toDate().toISOString() !== update.expectedUpdateTime
          ) {
            const error = new Error('Stok berubah. Muat ulang produk lalu coba lagi.');
            error.status = 409;
            throw error;
          }
        });
        stockUpdates.forEach((update, index) => {
          transaction.update(productRefs[index], {
            stock: update.expectedStock - update.quantity,
            reservedStock: update.expectedReservedStock - update.quantity,
            updatedAt: order.data.updatedAt,
          });
        });
        transaction.update(orderRef, order.data);
        cashflows.forEach((cashflow) => {
          transaction.create(db.collection('cashflows').doc(cashflow.data.id), cashflow.data);
        });
      });
      return order.data;
    },
    async releaseMarketplaceReservation({ order, reservations }) {
      if (getMode() === 'memory') {
        const currentOrder = memory.orders.get(order.id);
        if (
          !currentOrder ||
          currentOrder.paymentStatus !== 'pending' ||
          currentOrder.updatedAt !== order.expectedUpdateTime
        ) {
          const error = new Error('Status order berubah. Muat ulang lalu coba lagi.');
          error.status = 409;
          throw error;
        }
        for (const reservation of reservations) {
          const product = memory.products.get(reservation.id);
          if (
            !product ||
            (product.reservedStock || 0) !== reservation.expectedReservedStock ||
            product.updatedAt !== reservation.expectedUpdateTime
          ) {
            const error = new Error('Data reservasi stok berubah. Muat ulang lalu coba lagi.');
            error.status = 409;
            throw error;
          }
        }
        for (const reservation of reservations) {
          const product = memory.products.get(reservation.id);
          memory.products.set(reservation.id, {
            ...product,
            reservedStock: (product.reservedStock || 0) - reservation.quantity,
            updatedAt: order.data.updatedAt,
          });
        }
        memory.orders.set(order.id, {
          ...currentOrder,
          ...order.data,
          updatedAt: order.data.updatedAt,
        });
        return order.data;
      }

      if (getMode() === 'firestore-rest') {
        await commitFirestoreRestMarketplaceRelease({ order, reservations });
        return order.data;
      }

      const db = getDb();
      await db.runTransaction(async (transaction) => {
        const orderRef = db.collection('orders').doc(order.id);
        const productRefs = reservations.map((reservation) =>
          db.collection('products').doc(reservation.id)
        );
        const orderSnapshot = await transaction.get(orderRef);
        const productSnapshots = await Promise.all(
          productRefs.map((ref) => transaction.get(ref))
        );
        if (
          !orderSnapshot.exists ||
          orderSnapshot.data().paymentStatus !== 'pending' ||
          orderSnapshot.updateTime?.toDate().toISOString() !== order.expectedUpdateTime
        ) {
          const error = new Error('Status order berubah. Muat ulang lalu coba lagi.');
          error.status = 409;
          throw error;
        }
        productSnapshots.forEach((snapshot, index) => {
          const reservation = reservations[index];
          if (
            !snapshot.exists ||
            (snapshot.data().reservedStock || 0) !== reservation.expectedReservedStock ||
            snapshot.updateTime?.toDate().toISOString() !== reservation.expectedUpdateTime
          ) {
            const error = new Error('Data reservasi stok berubah. Muat ulang lalu coba lagi.');
            error.status = 409;
            throw error;
          }
        });
        reservations.forEach((reservation, index) => {
          transaction.update(productRefs[index], {
            reservedStock: reservation.expectedReservedStock - reservation.quantity,
            updatedAt: order.data.updatedAt,
          });
        });
        transaction.update(orderRef, order.data);
      });
      return order.data;
    },
    async updateProductIfUnchanged({ id, patch, expectedUpdateTime, expectedReservedStock }) {
      const updatedAt = new Date().toISOString();
      const data = { ...patch, updatedAt };
      if (getMode() === 'memory') {
        const product = memory.products.get(id);
        if (
          !product ||
          product.updatedAt !== expectedUpdateTime ||
          (product.reservedStock || 0) !== expectedReservedStock ||
          (Number(data.stock ?? product.stock) < expectedReservedStock)
        ) {
          const error = new Error('Stok produk berubah. Muat ulang lalu coba lagi.');
          error.status = 409;
          throw error;
        }
        const updated = { ...product, ...data, id };
        memory.products.set(id, updated);
        return updated;
      }

      if (getMode() === 'firestore-rest') {
        const existing = await col('products').getById(id);
        if (!existing) {
          const error = new Error('Produk tidak ditemukan.');
          error.status = 404;
          throw error;
        }
        await commitFirestoreRestProductUpdate({ id, patch: data, expectedUpdateTime });
        return { ...existing, ...data, id };
      }

      const db = getDb();
      const ref = db.collection('products').doc(id);
      let existing;
      await db.runTransaction(async (transaction) => {
        const snapshot = await transaction.get(ref);
        const product = snapshot.data();
        existing = product;
        const reservedStock = Number(product?.reservedStock || 0);
        if (
          !snapshot.exists ||
          snapshot.updateTime?.toDate().toISOString() !== expectedUpdateTime ||
          reservedStock !== expectedReservedStock ||
          Number(data.stock ?? product.stock) < reservedStock
        ) {
          const error = new Error('Stok produk berubah. Muat ulang lalu coba lagi.');
          error.status = 409;
          throw error;
        }
        transaction.update(ref, data);
      });
      return { ...existing, ...data, id };
    },
    async deleteUnreservedProduct({ id, expectedUpdateTime, expectedReservedStock }) {
      if (getMode() === 'memory') {
        const product = memory.products.get(id);
        if (
          !product ||
          product.updatedAt !== expectedUpdateTime ||
          (product.reservedStock || 0) !== expectedReservedStock ||
          expectedReservedStock > 0
        ) {
          const error = new Error('Produk berubah atau memiliki pesanan yang menunggu pembayaran.');
          error.status = 409;
          throw error;
        }
        memory.products.delete(id);
        return true;
      }

      if (getMode() === 'firestore-rest') {
        await commitFirestoreRestProductDelete({ id, expectedUpdateTime });
        return true;
      }

      const db = getDb();
      const ref = db.collection('products').doc(id);
      await db.runTransaction(async (transaction) => {
        const snapshot = await transaction.get(ref);
        const reservedStock = Number(snapshot.data()?.reservedStock || 0);
        if (
          !snapshot.exists ||
          snapshot.updateTime?.toDate().toISOString() !== expectedUpdateTime ||
          reservedStock !== expectedReservedStock ||
          reservedStock > 0
        ) {
          const error = new Error('Produk berubah atau memiliki pesanan yang menunggu pembayaran.');
          error.status = 409;
          throw error;
        }
        transaction.delete(ref);
      });
      return true;
    },
  };
}

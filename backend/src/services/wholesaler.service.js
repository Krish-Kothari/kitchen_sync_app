const prisma = require('../config/prisma');
const AppError = require('../utils/appError');
const { buildMilkRunRoute } = require('./routing.service');

/**
 * Marks a confirmed ConsolidatedPO as dispatched, transitions the parent pool
 * to DISPATCHED, and moves all LOCKED sub-orders into OUT_FOR_DELIVERY atomically.
 */
async function dispatchConsolidatedPO(
  poId,
  { db = prisma, now = new Date() } = {}
) {
  return db.$transaction(async (tx) => {
    const po = await tx.consolidatedPO.findUnique({
      where: { id: poId },
      include: {
        wholesaler: true,
        pool: {
          include: {
            commodity: { select: { name: true, unit: true } },
            subOrders: {
              where: { status: { not: 'CANCELLED' } },
              include: {
                kitchen: {
                  select: {
                    id: true,
                    name: true,
                    locality: true,
                    address: true,
                    latitude: true,
                    longitude: true,
                  },
                },
              },
              orderBy: { createdAt: 'asc' },
            },
          },
        },
      },
    });

    if (!po) {
      throw new AppError('Consolidated Purchase Order not found', 404);
    }

    if (po.pool.status === 'CANCELLED') {
      throw new AppError('Cannot dispatch a cancelled order pool', 409);
    }

    if (po.dispatchedAt || po.pool.status === 'DISPATCHED' || po.pool.status === 'COMPLETED') {
      return {
        alreadyDispatched: true,
        po,
        updatedSubOrdersCount: 0,
      };
    }

    const routeWaypoints =
      po.routeWaypoints ||
      buildMilkRunRoute({
        wholesaler: po.wholesaler,
        subOrders: po.pool.subOrders,
      });

    const updatedPo = await tx.consolidatedPO.update({
      where: { id: po.id },
      data: {
        dispatchedAt: now,
        routeWaypoints,
      },
    });

    await tx.orderPool.update({
      where: { id: po.poolId },
      data: { status: 'DISPATCHED' },
    });

    const subOrderResult = await tx.subOrder.updateMany({
      where: {
        poolId: po.poolId,
        status: 'LOCKED',
      },
      data: {
        status: 'OUT_FOR_DELIVERY',
      },
    });

    return {
      alreadyDispatched: false,
      po: {
        ...po,
        ...updatedPo,
      },
      routeWaypoints,
      updatedSubOrdersCount: subOrderResult.count,
    };
  });
}

module.exports = {
  dispatchConsolidatedPO,
};

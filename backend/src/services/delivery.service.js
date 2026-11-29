const prisma = require('../config/prisma');
const AppError = require('../utils/appError');
const { calculateSubOrderProjection } = require('../utils/tierPricing');

const MAX_WEIGHT_VARIANCE_RATIO = 0.08;

/**
 * Verifies a crate QR handoff inside a transaction, settles the sub-order invoice,
 * and marks the parent OrderPool COMPLETED once all active drops are delivered.
 */
async function verifyDeliveryHandoff(
  { qrCode, requesterId, requesterRole = 'KITCHEN_OWNER', receivedWeight },
  { db = prisma, now = new Date() } = {}
) {
  const normalizedQr = typeof qrCode === 'string' ? qrCode.trim() : '';
  if (!normalizedQr) {
    throw new AppError('Valid delivery qrCode is required', 400);
  }

  return db.$transaction(async (tx) => {
    const subOrder = await tx.subOrder.findUnique({
      where: { deliveryQrCode: normalizedQr },
      include: {
        kitchen: { select: { id: true, name: true, locality: true } },
        pool: {
          include: {
            commodity: { select: { id: true, name: true, unit: true, retailPrice: true } },
            consolidatedPO: { select: { id: true, poNumber: true } },
          },
        },
      },
    });

    if (!subOrder) {
      throw new AppError('Delivery QR token not found', 404);
    }

    const isOwner = subOrder.kitchenId === requesterId;
    const isPrivileged = requesterRole === 'ADMIN' || requesterRole === 'WHOLESALER';
    if (!isOwner && !isPrivileged) {
      throw new AppError('Forbidden: this delivery QR belongs to another kitchen', 403);
    }

    if (subOrder.status === 'CANCELLED') {
      throw new AppError('Cannot verify delivery for a cancelled sub-order', 409);
    }

    if (subOrder.status === 'PLEDGED') {
      throw new AppError(
        'Pool has not been confirmed yet. Delivery can only be verified after cutoff locks.',
        409
      );
    }

    if (subOrder.status === 'DELIVERED') {
      return {
        alreadyDelivered: true,
        poolCompleted: subOrder.pool.status === 'COMPLETED',
        subOrder: {
          id: subOrder.id,
          poolId: subOrder.poolId,
          status: subOrder.status,
          commodityName: subOrder.pool.commodity.name,
          unit: subOrder.pool.commodity.unit,
          quantityWeight: subOrder.quantityWeight,
          unitPriceLocked: subOrder.unitPriceLocked,
          totalAmount: subOrder.totalAmount,
          savingsAmount: subOrder.savingsAmount,
          deliveredAt: subOrder.deliveredAt,
        },
      };
    }

    let settledWeight = Number(subOrder.quantityWeight);
    let weightDiscrepancy = 0;

    if (receivedWeight !== undefined && receivedWeight !== null && receivedWeight !== '') {
      const measured = Number(receivedWeight);
      if (!Number.isFinite(measured) || measured <= 0) {
        throw new AppError('receivedWeight must be a positive number', 400);
      }

      const varianceRatio = Math.abs(measured - settledWeight) / Math.max(settledWeight, 1);
      if (varianceRatio > MAX_WEIGHT_VARIANCE_RATIO) {
        throw new AppError(
          `Measured weight (${measured} ${subOrder.pool.commodity.unit}) differs by more than 8% from ordered weight (${settledWeight} ${subOrder.pool.commodity.unit}). Flag for wholesaler adjustment.`,
          422,
          {
            code: 'WEIGHT_MISMATCH',
            orderedWeight: settledWeight,
            receivedWeight: measured,
          }
        );
      }

      weightDiscrepancy = Number((measured - settledWeight).toFixed(2));
      settledWeight = measured;
    }

    const lockedRate = Number(
      subOrder.unitPriceLocked ?? subOrder.pool.currentUnitPrice
    );
    const settlement = calculateSubOrderProjection(
      subOrder.pool.commodity.retailPrice,
      lockedRate,
      settledWeight
    );

    const updatedSubOrder = await tx.subOrder.update({
      where: { id: subOrder.id },
      data: {
        status: 'DELIVERED',
        deliveredAt: now,
        unitPriceLocked: lockedRate,
        totalAmount: settlement.totalAmount,
        savingsAmount: settlement.savingsAmount,
      },
    });

    // Auto-complete parent OrderPool when zero undelivered active sub-orders remain
    const remainingUndelivered = await tx.subOrder.count({
      where: {
        poolId: subOrder.poolId,
        status: { in: ['PLEDGED', 'LOCKED', 'OUT_FOR_DELIVERY'] },
      },
    });

    let poolCompleted = false;
    if (remainingUndelivered === 0 && subOrder.pool.status !== 'COMPLETED') {
      await tx.orderPool.update({
        where: { id: subOrder.poolId },
        data: { status: 'COMPLETED' },
      });
      poolCompleted = true;
    }

    return {
      alreadyDelivered: false,
      poolCompleted,
      weightDiscrepancy,
      poNumber: subOrder.pool.consolidatedPO?.poNumber || null,
      subOrder: {
        id: updatedSubOrder.id,
        poolId: updatedSubOrder.poolId,
        status: updatedSubOrder.status,
        commodityName: subOrder.pool.commodity.name,
        unit: subOrder.pool.commodity.unit,
        quantityWeight: settledWeight,
        unitPriceLocked: updatedSubOrder.unitPriceLocked,
        totalAmount: updatedSubOrder.totalAmount,
        savingsAmount: updatedSubOrder.savingsAmount,
        deliveredAt: updatedSubOrder.deliveredAt,
      },
    };
  });
}

module.exports = {
  MAX_WEIGHT_VARIANCE_RATIO,
  verifyDeliveryHandoff,
};

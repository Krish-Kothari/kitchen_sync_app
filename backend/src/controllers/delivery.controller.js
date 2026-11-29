const prisma = require('../config/prisma');
const { verifyDeliveryHandoff } = require('../services/delivery.service');

async function verifyHandoff(req, res, next) {
  try {
    const { qrCode, receivedWeight } = req.body;

    const result = await verifyDeliveryHandoff({
      qrCode,
      requesterId: req.user.id,
      requesterRole: req.user.role,
      receivedWeight,
    });

    res.status(200).json({
      message: result.alreadyDelivered
        ? 'Delivery already verified and settled'
        : 'Delivery verified and split micro-invoice settled',
      ...result,
    });
  } catch (err) {
    next(err);
  }
}

async function listPendingDeliveries(req, res, next) {
  try {
    const pending = await prisma.subOrder.findMany({
      where: {
        kitchenId: req.user.id,
        status: { in: ['LOCKED', 'OUT_FOR_DELIVERY'] },
      },
      include: {
        pool: {
          include: {
            commodity: {
              select: { name: true, unit: true, retailPrice: true },
            },
            consolidatedPO: {
              select: { poNumber: true, dispatchedAt: true, routeWaypoints: true },
            },
          },
        },
      },
      orderBy: { updatedAt: 'desc' },
    });

    res.status(200).json({
      count: pending.length,
      deliveries: pending,
    });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  verifyHandoff,
  listPendingDeliveries,
};

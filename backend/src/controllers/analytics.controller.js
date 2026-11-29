const prisma = require('../config/prisma');
const { computeKitchenAnalytics } = require('../services/analytics.service');

async function getMyKitchenAnalytics(req, res, next) {
  try {
    const monthsBack = Math.min(Math.max(Number(req.query.months) || 6, 1), 12);

    const subOrders = await prisma.subOrder.findMany({
      where: {
        kitchenId: req.user.id,
        status: { not: 'CANCELLED' },
      },
      include: {
        pool: {
          include: {
            commodity: {
              include: {
                tiers: { orderBy: { minWeight: 'asc' } },
              },
            },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    const analytics = computeKitchenAnalytics(subOrders, { monthsBack });

    res.status(200).json({
      monthsWindow: monthsBack,
      ...analytics,
    });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  getMyKitchenAnalytics,
};

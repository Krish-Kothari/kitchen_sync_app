const prisma = require('../config/prisma');
const AppError = require('../utils/appError');
const { buildMilkRunRoute } = require('../services/routing.service');
const { dispatchConsolidatedPO } = require('../services/wholesaler.service');

async function listConsolidatedPOs(req, res, next) {
  try {
    const { status } = req.query;
    const allowedStatuses = ['CONFIRMED', 'DISPATCHED', 'COMPLETED'];

    const pos = await prisma.consolidatedPO.findMany({
      where:
        status && allowedStatuses.includes(String(status).toUpperCase())
          ? { pool: { status: String(status).toUpperCase() } }
          : {},
      include: {
        wholesaler: {
          select: { id: true, businessName: true, mandiAddress: true },
        },
        pool: {
          include: {
            commodity: { select: { id: true, name: true, unit: true, category: true } },
            _count: { select: { subOrders: true } },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    res.status(200).json({
      count: pos.length,
      purchaseOrders: pos.map((po) => ({
        id: po.id,
        poNumber: po.poNumber,
        poolId: po.poolId,
        poolStatus: po.pool.status,
        hubLocality: po.pool.hubLocality,
        commodityName: po.pool.commodity.name,
        unit: po.pool.commodity.unit,
        totalWeight: po.totalWeight,
        finalUnitPrice: po.finalUnitPrice,
        totalCost: po.totalCost,
        kitchensCount: po.pool._count.subOrders,
        dispatchedAt: po.dispatchedAt,
        stopsCount: po.routeWaypoints?.stops?.length || 0,
        estimatedDurationMinutes: po.routeWaypoints?.estimatedDurationMinutes || 0,
        wholesaler: po.wholesaler,
        createdAt: po.createdAt,
      })),
    });
  } catch (err) {
    next(err);
  }
}

async function getMilkRunRouteForPO(req, res, next) {
  try {
    const { poId } = req.params;

    const po = await prisma.consolidatedPO.findUnique({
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
                    phone: true,
                    latitude: true,
                    longitude: true,
                  },
                },
              },
            },
          },
        },
      },
    });

    if (!po) {
      throw new AppError('Consolidated Purchase Order not found', 404);
    }

    const route =
      po.routeWaypoints ||
      buildMilkRunRoute({
        wholesaler: po.wholesaler,
        subOrders: po.pool.subOrders,
      });

    res.status(200).json({
      poId: po.id,
      poNumber: po.poNumber,
      poolStatus: po.pool.status,
      commodityName: po.pool.commodity.name,
      unit: po.pool.commodity.unit,
      totalWeight: po.totalWeight,
      dispatchedAt: po.dispatchedAt,
      route,
    });
  } catch (err) {
    next(err);
  }
}

async function markPODispatched(req, res, next) {
  try {
    const { poId } = req.params;
    const result = await dispatchConsolidatedPO(poId);

    res.status(200).json({
      message: result.alreadyDispatched
        ? 'Purchase Order was already dispatched'
        : `Dispatched ${result.po.poNumber} for milk-run delivery (${result.updatedSubOrdersCount} kitchen stops notified)`,
      ...result,
    });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  listConsolidatedPOs,
  getMilkRunRouteForPO,
  markPODispatched,
};

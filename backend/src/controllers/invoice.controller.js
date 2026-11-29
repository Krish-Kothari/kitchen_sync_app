const prisma = require('../config/prisma');
const AppError = require('../utils/appError');
const { resolveTierPrice } = require('../utils/tierPricing');
const { buildSplitInvoiceLedger } = require('../services/invoice.service');

async function getMyPoolInvoice(req, res, next) {
  try {
    const { poolId } = req.params;

    const pool = await prisma.orderPool.findUnique({
      where: { id: poolId },
      include: {
        commodity: {
          include: {
            tiers: { orderBy: { minWeight: 'asc' } },
            wholesaler: {
              select: {
                id: true,
                businessName: true,
                mandiAddress: true,
                phone: true,
              },
            },
          },
        },
        consolidatedPO: true,
        subOrders: {
          where: {
            kitchenId: req.user.id,
            status: { not: 'CANCELLED' },
          },
          include: {
            kitchen: {
              select: { id: true, name: true, address: true, locality: true },
            },
          },
          orderBy: { createdAt: 'asc' },
        },
      },
    });

    if (!pool) {
      throw new AppError('Order pool not found', 404);
    }

    if (!pool.subOrders.length) {
      throw new AppError('No active sub-order found for your kitchen in this pool', 404);
    }

    const pricing = resolveTierPrice(
      pool.commodity.retailPrice,
      pool.commodity.tiers,
      pool.currentWeight
    );

    const effectiveUnitPrice = pool.consolidatedPO
      ? Number(pool.consolidatedPO.finalUnitPrice)
      : pricing.unitPrice;

    const ledger = buildSplitInvoiceLedger({
      subOrders: pool.subOrders,
      retailPrice: pool.commodity.retailPrice,
      finalUnitPrice: effectiveUnitPrice,
      unit: pool.commodity.unit,
    });

    res.status(200).json({
      poolId: pool.id,
      poolStatus: pool.status,
      isFinalized: Boolean(pool.consolidatedPO),
      poNumber: pool.consolidatedPO?.poNumber || null,
      commodity: {
        name: pool.commodity.name,
        unit: pool.commodity.unit,
        retailPrice: pool.commodity.retailPrice,
      },
      wholesaler: pool.commodity.wholesaler,
      activeTierName: pricing.activeTierName,
      finalUnitPrice: effectiveUnitPrice,
      myInvoices: ledger.invoices,
      totals: ledger.totals,
    });
  } catch (err) {
    next(err);
  }
}

module.exports = { getMyPoolInvoice };

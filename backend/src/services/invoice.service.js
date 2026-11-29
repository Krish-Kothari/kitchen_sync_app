const { calculateSubOrderProjection } = require('../utils/tierPricing');

/**
 * Computes retroactive split micro-invoices for every active participant so early
 * joiners automatically receive the deepest wholesale discount tier unlocked at cutoff.
 */
function buildSplitInvoiceLedger({ subOrders = [], retailPrice, finalUnitPrice, unit = 'kg' }) {
  let aggregatePayable = 0;
  let aggregateRetail = 0;
  let aggregateSavings = 0;

  const invoices = subOrders.map((order) => {
    const calc = calculateSubOrderProjection(
      retailPrice,
      finalUnitPrice,
      order.quantityWeight
    );

    aggregatePayable += calc.totalAmount;
    aggregateRetail += calc.retailAmount;
    aggregateSavings += calc.savingsAmount;

    return {
      subOrderId: order.id,
      kitchenId: order.kitchenId,
      kitchenName: order.kitchen?.name || 'Cloud Kitchen',
      quantityWeight: Number(order.quantityWeight),
      unit,
      unitPriceLocked: calc.effectiveUnitPrice,
      retailUnitPrice: Number(retailPrice),
      totalAmount: calc.totalAmount,
      retailAmount: calc.retailAmount,
      savingsAmount: calc.savingsAmount,
      deliveryQrCode: order.deliveryQrCode,
    };
  });

  return {
    invoices,
    totals: {
      participants: invoices.length,
      totalPayable: Number(aggregatePayable.toFixed(2)),
      totalRetailValue: Number(aggregateRetail.toFixed(2)),
      totalSavings: Number(aggregateSavings.toFixed(2)),
    },
  };
}

/**
 * Locks every active sub-order inside the transaction with its retroactive final unit price,
 * exact payable amount, and net wholesale savings.
 */
async function settleRetroactiveInvoices(tx, { pool, subOrders, finalUnitPrice }) {
  const ledger = buildSplitInvoiceLedger({
    subOrders,
    retailPrice: pool.commodity.retailPrice,
    finalUnitPrice,
    unit: pool.commodity.unit,
  });

  for (const inv of ledger.invoices) {
    await tx.subOrder.update({
      where: { id: inv.subOrderId },
      data: {
        status: 'LOCKED',
        unitPriceLocked: inv.unitPriceLocked,
        totalAmount: inv.totalAmount,
        savingsAmount: inv.savingsAmount,
      },
    });
  }

  return ledger;
}

module.exports = {
  buildSplitInvoiceLedger,
  settleRetroactiveInvoices,
};

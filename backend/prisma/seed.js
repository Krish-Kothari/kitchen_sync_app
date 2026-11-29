const prisma = require('../src/config/prisma');
const { hashPassword } = require('../src/utils/auth');
const { buildMilkRunRoute } = require('../src/services/routing.service');

async function seed() {
  console.log('[seed] Seeding CloudPool Pune evaluation dataset...');

  const wholesaler = await prisma.wholesaler.upsert({
    where: { email: 'dispatch@gultekdimandi.in' },
    update: {},
    create: {
      businessName: 'Gultekdi Agro Wholesale Co.',
      contactName: 'Ramesh Deshmukh',
      email: 'dispatch@gultekdimandi.in',
      phone: '+919822011223',
      mandiAddress: 'Gate 4, Market Yard, Gultekdi, Pune, Maharashtra 411037',
      latitude: 18.4917,
      longitude: 73.8732,
      rating: 4.8,
    },
  });

  const catalogData = [
    {
      name: 'Nashik Red Onions (Grade A)',
      category: 'Vegetables',
      unit: 'kg',
      retailPrice: 42,
      baseMoqWeight: 50,
      maxPoolCapacity: 300,
      tiers: [
        { tierName: 'Tier 1 (MOQ)', minWeight: 50, unitPrice: 34 },
        { tierName: 'Tier 2 (Bulk)', minWeight: 100, unitPrice: 29 },
        { tierName: 'Tier 3 (Mandi)', minWeight: 200, unitPrice: 25 },
      ],
    },
    {
      name: 'Refined Sunflower Cooking Oil',
      category: 'Oils & Fats',
      unit: 'L',
      retailPrice: 148,
      baseMoqWeight: 40,
      maxPoolCapacity: 250,
      tiers: [
        { tierName: 'Tier 1 (MOQ)', minWeight: 40, unitPrice: 132 },
        { tierName: 'Tier 2 (Bulk)', minWeight: 100, unitPrice: 124 },
        { tierName: 'Tier 3 (Mandi)', minWeight: 180, unitPrice: 118 },
      ],
    },
    {
      name: 'Aged Basmati Biryani Rice',
      category: 'Grains',
      unit: 'kg',
      retailPrice: 115,
      baseMoqWeight: 50,
      maxPoolCapacity: 300,
      tiers: [
        { tierName: 'Tier 1 (MOQ)', minWeight: 50, unitPrice: 96 },
        { tierName: 'Tier 2 (Bulk)', minWeight: 120, unitPrice: 88 },
        { tierName: 'Tier 3 (Mandi)', minWeight: 220, unitPrice: 81 },
      ],
    },
    {
      name: 'Fresh Malai Paneer Block',
      category: 'Dairy',
      unit: 'kg',
      retailPrice: 360,
      baseMoqWeight: 25,
      maxPoolCapacity: 120,
      tiers: [
        { tierName: 'Tier 1 (MOQ)', minWeight: 25, unitPrice: 315 },
        { tierName: 'Tier 2 (Bulk)', minWeight: 60, unitPrice: 290 },
        { tierName: 'Tier 3 (Mandi)', minWeight: 100, unitPrice: 270 },
      ],
    },
    {
      name: 'Hybrid Farm Tomatoes',
      category: 'Vegetables',
      unit: 'kg',
      retailPrice: 38,
      baseMoqWeight: 40,
      maxPoolCapacity: 240,
      tiers: [
        { tierName: 'Tier 1 (MOQ)', minWeight: 40, unitPrice: 30 },
        { tierName: 'Tier 2 (Bulk)', minWeight: 100, unitPrice: 25 },
        { tierName: 'Tier 3 (Mandi)', minWeight: 180, unitPrice: 21 },
      ],
    },
  ];

  const commoditiesByName = new Map();
  for (const item of catalogData) {
    let commodity = await prisma.commodity.findFirst({
      where: { name: item.name, wholesalerId: wholesaler.id },
    });

    if (!commodity) {
      commodity = await prisma.commodity.create({
        data: {
          wholesalerId: wholesaler.id,
          name: item.name,
          category: item.category,
          unit: item.unit,
          retailPrice: item.retailPrice,
          baseMoqWeight: item.baseMoqWeight,
          maxPoolCapacity: item.maxPoolCapacity,
        },
      });
    }

    for (const tier of item.tiers) {
      await prisma.discountTier.upsert({
        where: {
          commodityId_minWeight: {
            commodityId: commodity.id,
            minWeight: tier.minWeight,
          },
        },
        update: { tierName: tier.tierName, unitPrice: tier.unitPrice },
        create: {
          commodityId: commodity.id,
          tierName: tier.tierName,
          minWeight: tier.minWeight,
          unitPrice: tier.unitPrice,
        },
      });
    }

    commoditiesByName.set(item.name, commodity);
  }

  const demoKitchenHash = await hashPassword('Kitchen@123');
  const demoWholesalerHash = await hashPassword('Wholesaler@123');

  // 6 kitchens clustered within 2.5 km (Kothrud / Karve Nagar / Erandwane / Deccan)
  // + 1 outer-ring Bavdhan kitchen (~4 km for 3km->5km auto-expansion demos)
  // + 1 Wholesaler portal user for RBAC dispatch demos
  const accounts = [
    {
      name: 'SpiceRoute Cloud Kitchen',
      ownerName: 'Aarav Kulkarni',
      email: 'spiceroute@cloudpool.dev',
      phone: '+919850100001',
      role: 'KITCHEN_OWNER',
      passwordHash: demoKitchenHash,
      address: 'Shop 12, Paud Road, Kothrud, Pune',
      locality: 'Kothrud',
      latitude: 18.5074,
      longitude: 73.8077,
    },
    {
      name: 'TandoorBox Express',
      ownerName: 'Meera Joshi',
      email: 'tandoorbox@cloudpool.dev',
      phone: '+919850100002',
      role: 'KITCHEN_OWNER',
      passwordHash: demoKitchenHash,
      address: 'Lane 4, Karve Nagar, Pune',
      locality: 'Karve Nagar',
      latitude: 18.4962,
      longitude: 73.8165,
    },
    {
      name: 'Wok & Bowl Co.',
      ownerName: 'Rohan Patil',
      email: 'wokbowl@cloudpool.dev',
      phone: '+919850100003',
      role: 'KITCHEN_OWNER',
      passwordHash: demoKitchenHash,
      address: 'Unit 7, Law College Rd, Erandwane, Pune',
      locality: 'Erandwane',
      latitude: 18.5118,
      longitude: 73.8286,
    },
    {
      name: 'Deccan Dosa Lab',
      ownerName: 'Priya Deshpande',
      email: 'deccandosa@cloudpool.dev',
      phone: '+919850100004',
      role: 'KITCHEN_OWNER',
      passwordHash: demoKitchenHash,
      address: 'Bhandarkar Road Annex, Deccan, Pune',
      locality: 'Deccan',
      latitude: 18.5156,
      longitude: 73.8342,
    },
    {
      name: 'Kothrud Curry House',
      ownerName: 'Siddharth Bhosale',
      email: 'curryhouse@cloudpool.dev',
      phone: '+919850100005',
      role: 'KITCHEN_OWNER',
      passwordHash: demoKitchenHash,
      address: 'Near MIT College Road, Kothrud, Pune',
      locality: 'Kothrud',
      latitude: 18.5142,
      longitude: 73.8148,
    },
    {
      name: 'RollCraft Kitchens',
      ownerName: 'Neha Chavan',
      email: 'rollcraft@cloudpool.dev',
      phone: '+919850100006',
      role: 'KITCHEN_OWNER',
      passwordHash: demoKitchenHash,
      address: 'DP Road, Ideal Colony, Kothrud, Pune',
      locality: 'Kothrud',
      latitude: 18.5031,
      longitude: 73.8189,
    },
    {
      name: 'Bavdhan Bistro Cloud',
      ownerName: 'Vikram Kale',
      email: 'bavdhanbistro@cloudpool.dev',
      phone: '+919850100007',
      role: 'KITCHEN_OWNER',
      passwordHash: demoKitchenHash,
      address: 'NDA Pashan Road, Bavdhan, Pune',
      locality: 'Bavdhan',
      latitude: 18.5135,
      longitude: 73.7705,
    },
    {
      name: 'Gultekdi Agro Dispatch Portal',
      ownerName: 'Ramesh Deshmukh',
      email: 'wholesaler@gultekdimandi.in',
      phone: '+919822011299',
      role: 'WHOLESALER',
      passwordHash: demoWholesalerHash,
      address: 'Gate 4, Market Yard, Gultekdi, Pune',
      locality: 'Gultekdi',
      latitude: 18.4917,
      longitude: 73.8732,
    },
  ];

  const kitchensByEmail = new Map();
  for (const acc of accounts) {
    const record = await prisma.kitchen.upsert({
      where: { email: acc.email },
      update: {},
      create: {
        ...acc,
        isVerified: true,
      },
    });
    kitchensByEmail.set(acc.email, record);
  }

  const existingPools = await prisma.orderPool.count();
  if (existingPools === 0) {
    const k1 = kitchensByEmail.get('spiceroute@cloudpool.dev');
    const k2 = kitchensByEmail.get('tandoorbox@cloudpool.dev');
    const k3 = kitchensByEmail.get('wokbowl@cloudpool.dev');
    const k5 = kitchensByEmail.get('curryhouse@cloudpool.dev');

    const onions = commoditiesByName.get('Nashik Red Onions (Grade A)');
    const oil = commoditiesByName.get('Refined Sunflower Cooking Oil');
    const rice = commoditiesByName.get('Aged Basmati Biryani Rice');
    const paneer = commoditiesByName.get('Fresh Malai Paneer Block');

    const now = Date.now();
    const in4Hours = new Date(now + 4 * 60 * 60 * 1000);
    const in2Hours = new Date(now + 2 * 60 * 60 * 1000);

    // 1. Live OPEN Onion Pool at 40/50 kg: a single 10 kg live join during evaluation unlocks Tier 1!
    const liveOnionPool = await prisma.orderPool.create({
      data: {
        commodityId: onions.id,
        createdById: k2.id,
        hubLocality: 'Kothrud',
        centerLatitude: k1.latitude,
        centerLongitude: k1.longitude,
        radiusMeters: 3000,
        currentWeight: 40,
        moqWeight: 50,
        maxCapacity: 300,
        currentUnitPrice: 42,
        status: 'OPEN',
        cutoffAt: in4Hours,
      },
    });

    await prisma.subOrder.createMany({
      data: [
        {
          poolId: liveOnionPool.id,
          kitchenId: k2.id,
          idempotencyKey: 'seed_live_onion_k2',
          quantityWeight: 25,
          totalAmount: 1050,
          savingsAmount: 0,
          status: 'PLEDGED',
        },
        {
          poolId: liveOnionPool.id,
          kitchenId: k5.id,
          idempotencyKey: 'seed_live_onion_k5',
          quantityWeight: 15,
          totalAmount: 630,
          savingsAmount: 0,
          status: 'PLEDGED',
        },
      ],
    });

    // 2. Live OPEN Cooking Oil Pool already past MOQ (90/40 L) -> 10 L away from Tier 2!
    const liveOilPool = await prisma.orderPool.create({
      data: {
        commodityId: oil.id,
        createdById: k3.id,
        hubLocality: 'Erandwane',
        centerLatitude: k3.latitude,
        centerLongitude: k3.longitude,
        radiusMeters: 3000,
        currentWeight: 90,
        moqWeight: 40,
        maxCapacity: 250,
        currentUnitPrice: 132,
        status: 'OPEN',
        cutoffAt: in2Hours,
      },
    });

    await prisma.subOrder.createMany({
      data: [
        {
          poolId: liveOilPool.id,
          kitchenId: k3.id,
          idempotencyKey: 'seed_live_oil_k3',
          quantityWeight: 50,
          totalAmount: 6600,
          savingsAmount: 800,
          status: 'PLEDGED',
        },
        {
          poolId: liveOilPool.id,
          kitchenId: k1.id,
          idempotencyKey: 'seed_live_oil_k1',
          quantityWeight: 40,
          totalAmount: 5280,
          savingsAmount: 640,
          status: 'PLEDGED',
        },
      ],
    });

    // 3. CONFIRMED Pool with ConsolidatedPO + Milk-Run Waypoints + predictable QR token for live scan demo
    const confirmedRicePool = await prisma.orderPool.create({
      data: {
        commodityId: rice.id,
        createdById: k1.id,
        hubLocality: 'Kothrud',
        centerLatitude: k1.latitude,
        centerLongitude: k1.longitude,
        radiusMeters: 3000,
        currentWeight: 130,
        moqWeight: 50,
        maxCapacity: 300,
        currentUnitPrice: 88,
        status: 'DISPATCHED',
        cutoffAt: new Date(now - 2 * 60 * 60 * 1000),
      },
    });

    const riceSub1 = await prisma.subOrder.create({
      data: {
        poolId: confirmedRicePool.id,
        kitchenId: k1.id,
        idempotencyKey: 'seed_confirmed_rice_k1',
        quantityWeight: 60,
        unitPriceLocked: 88,
        totalAmount: 5280,
        savingsAmount: 1620,
        deliveryQrCode: 'DEMO-QR-KOTHRUD-001',
        status: 'OUT_FOR_DELIVERY',
      },
    });

    const riceSub2 = await prisma.subOrder.create({
      data: {
        poolId: confirmedRicePool.id,
        kitchenId: k2.id,
        idempotencyKey: 'seed_confirmed_rice_k2',
        quantityWeight: 70,
        unitPriceLocked: 88,
        totalAmount: 6160,
        savingsAmount: 1890,
        deliveryQrCode: 'DEMO-QR-KARVENAGAR-002',
        status: 'OUT_FOR_DELIVERY',
      },
    });

    const demoRoute = buildMilkRunRoute({
      wholesaler,
      subOrders: [
        { ...riceSub1, kitchen: k1 },
        { ...riceSub2, kitchen: k2 },
      ],
    });

    await prisma.consolidatedPO.create({
      data: {
        poolId: confirmedRicePool.id,
        wholesalerId: wholesaler.id,
        poNumber: 'PO-DEMO-KOTH-RICE1',
        totalWeight: 130,
        finalUnitPrice: 88,
        totalCost: 11440,
        routeWaypoints: demoRoute,
        dispatchedAt: new Date(now - 45 * 60 * 1000),
      },
    });

    // 4. Historical COMPLETED pools over past months so AnalyticsScreen renders rich savings bars immediately
    const monthsAgo = (m) => {
      const d = new Date();
      d.setMonth(d.getMonth() - m);
      return d;
    };

    const historicalSeeds = [
      { monthsBack: 3, commodity: onions, weight: 80, unitPrice: 25, key: 'hist_m3_onion' },
      { monthsBack: 2, commodity: oil, weight: 65, unitPrice: 118, key: 'hist_m2_oil' },
      { monthsBack: 1, commodity: paneer, weight: 30, unitPrice: 270, key: 'hist_m1_paneer' },
    ];

    for (const h of historicalSeeds) {
      const completedDate = monthsAgo(h.monthsBack);
      const histPool = await prisma.orderPool.create({
        data: {
          commodityId: h.commodity.id,
          createdById: k1.id,
          hubLocality: 'Kothrud',
          centerLatitude: k1.latitude,
          centerLongitude: k1.longitude,
          radiusMeters: 3000,
          currentWeight: 200,
          moqWeight: h.commodity.baseMoqWeight,
          maxCapacity: h.commodity.maxPoolCapacity,
          currentUnitPrice: h.unitPrice,
          status: 'COMPLETED',
          cutoffAt: completedDate,
          createdAt: completedDate,
        },
      });

      const totalAmount = Number((h.weight * h.unitPrice).toFixed(2));
      const savingsAmount = Number(((h.commodity.retailPrice - h.unitPrice) * h.weight).toFixed(2));

      await prisma.subOrder.create({
        data: {
          poolId: histPool.id,
          kitchenId: k1.id,
          idempotencyKey: h.key,
          quantityWeight: h.weight,
          unitPriceLocked: h.unitPrice,
          totalAmount,
          savingsAmount,
          status: 'DELIVERED',
          deliveredAt: completedDate,
          createdAt: completedDate,
        },
      });
    }
  }

  console.log(
    '[seed] Complete! Seeded 1 wholesaler, 5 commodities, 7 Pune cloud kitchens, live pools, dispatched PO (DEMO-QR-KOTHRUD-001), and 3-month savings history.'
  );
}

seed()
  .catch((err) => {
    console.error('[seed] Error:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

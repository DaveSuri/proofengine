"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.INVARIANT_PACKS = void 0;
exports.getInvariantPack = getInvariantPack;
exports.INVARIANT_PACKS = [
    {
        id: 'multi-currency-jpy-bhd',
        title: 'Multi-Currency Minor Units (JPY 0-dec, USD 2-dec, BHD 3-dec)',
        category: 'multi-currency',
        description: 'Prevents 100x over/under-charging when converting major currency amounts into zero-decimal (JPY/KRW), two-decimal (USD/INR), or three-decimal (BHD/KWD/OMR) minor units.',
        invariants: [
            'minor_units == Math.round(major_amount * multiplier)',
            'converted_major >= 0',
        ],
        buggyExample: `// Multi-Currency Bug: hardcoding * 100 breaks JPY (0 decimals) and BHD (3 decimals)!
// @proofengine:boundary major_amount in [1, 10000]
// @proofengine:boundary currency_decimals in [0, 3]
// @proofengine:boundary expected_multiplier == 1

export function toGatewayMinorUnits(
  majorAmount: number,
  currencyDecimals: number,
  expectedMultiplier: number,
) {
  // BUG: assumes 100 minor units per major unit even for JPY (0 decimals => multiplier 1)
  const billedMinorUnits = Math.round(majorAmount * 100);
  const exactMinorUnits = Math.round(majorAmount * expectedMultiplier);
  const drift = billedMinorUnits - exactMinorUnits;

  // @proofengine:invariant billed_minor_units == exact_minor_units
  return { billedMinorUnits, exactMinorUnits, drift };
}`,
        fixedExample: `// Fixed: Use ISO-4217 currency_decimals exponent (JPY=1, USD=100, BHD=1000)
// @proofengine:boundary major_amount in [1, 10000]
// @proofengine:boundary currency_decimals in [0, 3]
// @proofengine:boundary expected_multiplier == 1000

export function toGatewayMinorUnits(
  majorAmount: number,
  currencyDecimals: number,
  expectedMultiplier: number,
) {
  const multiplier = currencyDecimals === 0 ? 1 : currencyDecimals === 3 ? 1000 : 100;
  const billedMinorUnits = Math.round(majorAmount * expectedMultiplier);
  const exactMinorUnits = Math.round(majorAmount * expectedMultiplier);
  const drift = billedMinorUnits - exactMinorUnits;

  // @proofengine:invariant billed_minor_units == exact_minor_units
  return { billedMinorUnits, exactMinorUnits, multiplier, drift };
}`,
    },
    {
        id: 'stripe-connect-razorpay-split',
        title: 'Stripe Connect & Razorpay Route Marketplace Splits',
        category: 'marketplace',
        description: 'Proves 3-way split conservation (merchant payout + platform fee + gateway fee == gross amount) and guarantees payouts never go negative or leak cents on rounding.',
        invariants: [
            'merchant_payout + platform_fee + gateway_fee == gross_amount',
            'merchant_payout >= 0',
        ],
        buggyExample: `// Marketplace Split Bug: independent Math.floor() rounding leaks cents on Stripe Connect / Razorpay Route
// @proofengine:boundary gross_amount in [100, 100000]
// @proofengine:boundary platform_bps == 1500
// @proofengine:boundary gateway_bps == 290

export function computeMarketplaceSplit(
  grossAmount: number,
  platformBps: number,
  gatewayBps: number,
) {
  // BUG: rounding all 3 shares independently causes sum != grossAmount
  const platformFee = Math.floor((grossAmount * platformBps) / 10000);
  const gatewayFee = Math.floor((grossAmount * gatewayBps) / 10000);
  const merchantPayout = Math.floor((grossAmount * (10000 - platformBps - gatewayBps)) / 10000);
  const drift = (merchantPayout + platformFee + gatewayFee) - grossAmount;

  // @proofengine:invariant merchant_payout + platform_fee + gateway_fee == gross_amount
  return { merchantPayout, platformFee, gatewayFee, drift };
}`,
        fixedExample: `// Fixed: Compute platform + gateway fees in integer minor units, assign exact remainder to merchant payout
// @proofengine:boundary gross_amount in [100, 100000]
// @proofengine:boundary platform_bps == 1500
// @proofengine:boundary gateway_bps == 290

export function computeMarketplaceSplit(
  grossAmount: number,
  platformBps: number,
  gatewayBps: number,
) {
  const platformFee = Math.floor((grossAmount * platformBps) / 10000);
  const gatewayFee = Math.floor((grossAmount * gatewayBps) / 10000);
  const merchantPayout = grossAmount - platformFee - gatewayFee;
  const drift = (merchantPayout + platformFee + gatewayFee) - grossAmount;

  // @proofengine:invariant merchant_payout + platform_fee + gateway_fee == gross_amount
  return { merchantPayout, platformFee, gatewayFee, drift };
}`,
    },
    {
        id: 'usage-based-metering',
        title: 'Usage-Based Metering & Tiered Overage',
        category: 'metering',
        description: 'Prevents negative overage bills when customer usage falls below their included monthly quota (e.g. API calls, tokens, or seats).',
        invariants: ['total_bill_cents >= base_plan_cents'],
        buggyExample: `// Usage-Based Metering Bug: missing Math.max(0, ...) gives customer a refund when under quota!
// @proofengine:boundary base_plan_cents == 4900
// @proofengine:boundary included_units == 500
// @proofengine:boundary total_usage in [0, 2000]
// @proofengine:boundary unit_overage_cents == 10

export function calculateMeteredInvoice(
  basePlanCents: number,
  includedUnits: number,
  totalUsage: number,
  unitOverageCents: number,
) {
  // BUG: when totalUsage < includedUnits, overageUnits is negative!
  const overageUnits = totalUsage - includedUnits;
  const totalBillCents = basePlanCents + overageUnits * unitOverageCents;

  // @proofengine:invariant total_bill_cents >= base_plan_cents
  return { overageUnits, totalBillCents };
}`,
        fixedExample: `// Fixed: Clamp overage units at 0 so under-usage never reduces the base subscription fee
// @proofengine:boundary base_plan_cents == 4900
// @proofengine:boundary included_units == 500
// @proofengine:boundary total_usage in [0, 2000]
// @proofengine:boundary unit_overage_cents == 10

export function calculateMeteredInvoice(
  basePlanCents: number,
  includedUnits: number,
  totalUsage: number,
  unitOverageCents: number,
) {
  const overageUnits = Math.max(0, totalUsage - includedUnits);
  const totalBillCents = basePlanCents + overageUnits * unitOverageCents;

  // @proofengine:invariant total_bill_cents >= base_plan_cents
  return { overageUnits, totalBillCents };
}`,
    },
    {
        id: 'stripe-proration',
        title: 'Stripe Mid-Cycle Proration Conservation',
        category: 'billing',
        description: 'Catches per-seat floor rounding drift across 365-day billing cycles and enforces aggregate integer-cents conservation.',
        invariants: ['total_credits + balance_due == expected_invoice_amount'],
        buggyExample: `// @proofengine:boundary remaining_days in [1, 364]
// @proofengine:boundary seats in [2, 100]
// @proofengine:boundary annual_seat_price_cents == 120000
// @proofengine:boundary discount_rate == 0.175
export function prorate(remainingDays: number, seats: number, annualSeatPriceCents: number, discountRate: number) {
  const netSeatPriceCents = annualSeatPriceCents * (1 - discountRate);
  const expectedInvoiceAmount = Math.round(seats * netSeatPriceCents);
  const totalCredits = seats * Math.floor((remainingDays / 365) * netSeatPriceCents);
  const balanceDue = seats * Math.floor(((365 - remainingDays) / 365) * netSeatPriceCents);
  // @proofengine:invariant total_credits + balance_due == expected_invoice_amount
  return { totalCredits, balanceDue, expectedInvoiceAmount };
}`,
        fixedExample: `// @proofengine:boundary remaining_days in [1, 364]
// @proofengine:boundary seats in [2, 100]
// @proofengine:boundary annual_seat_price_cents == 120000
// @proofengine:boundary discount_rate == 0.175
export function prorate(remainingDays: number, seats: number, annualSeatPriceCents: number, discountRate: number) {
  const netSeatPriceCents = annualSeatPriceCents * (1 - discountRate);
  const expectedInvoiceAmount = Math.round(seats * netSeatPriceCents);
  const totalCredits = Math.round((remainingDays / 365) * expectedInvoiceAmount);
  const balanceDue = expectedInvoiceAmount - totalCredits;
  // @proofengine:invariant total_credits + balance_due == expected_invoice_amount
  return { totalCredits, balanceDue, expectedInvoiceAmount };
}`,
    },
    {
        id: 'coupon-clamp',
        title: 'Coupon & Referral Credit Non-Negativity',
        category: 'security',
        description: 'Prevents stacked promo codes and referral credits from producing negative invoice charges.',
        invariants: ['final_charge >= 0'],
        buggyExample: `// @proofengine:boundary base_price == 2900
// @proofengine:boundary coupon_discount in [0, 1000]
// @proofengine:boundary referral_credit in [0, 3000]
export function applyDiscounts(basePrice: number, couponDiscount: number, referralCredit: number) {
  const finalPrice = basePrice - couponDiscount - referralCredit;
  // @proofengine:invariant final_charge >= 0
  return finalPrice;
}`,
        fixedExample: `// @proofengine:boundary base_price == 2900
// @proofengine:boundary coupon_discount in [0, 1000]
// @proofengine:boundary referral_credit in [0, 3000]
export function applyDiscounts(basePrice: number, couponDiscount: number, referralCredit: number) {
  const finalPrice = Math.max(0, basePrice - couponDiscount - referralCredit);
  // @proofengine:invariant final_charge >= 0
  return finalPrice;
}`,
    },
];
function getInvariantPack(id) {
    return exports.INVARIANT_PACKS.find(p => p.id === id);
}
//# sourceMappingURL=packs.js.map
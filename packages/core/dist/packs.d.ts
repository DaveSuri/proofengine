export interface InvariantPack {
    id: string;
    title: string;
    category: 'billing' | 'multi-currency' | 'marketplace' | 'metering' | 'tax' | 'security';
    description: string;
    invariants: string[];
    buggyExample: string;
    fixedExample: string;
}
export declare const INVARIANT_PACKS: InvariantPack[];
export declare function getInvariantPack(id: string): InvariantPack | undefined;
//# sourceMappingURL=packs.d.ts.map
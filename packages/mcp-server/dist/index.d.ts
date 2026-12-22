#!/usr/bin/env node
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
export declare const server: Server;
export declare function toolVerifyInvariants(args: Record<string, unknown>): Promise<{
    content: {
        type: "text";
        text: string;
    }[];
    isError: boolean;
}>;
export declare function toolPurchaseSubscription(args: Record<string, unknown>): Promise<{
    content: {
        type: "text";
        text: string;
    }[];
    isError: boolean;
}>;
export declare function toolCheckQuota(args: Record<string, unknown>): {
    content: {
        type: "text";
        text: string;
    }[];
    isError: boolean;
};
export declare function toolScanFinancialCode(args: Record<string, unknown>): {
    content: {
        type: "text";
        text: string;
    }[];
    isError: boolean;
};
//# sourceMappingURL=index.d.ts.map
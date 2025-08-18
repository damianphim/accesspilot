export class TokenLimiter {
    private static MAX_TOKENS = 1000;
    private static MAX_CHUNK_SIZE = 500;

    static truncateCode(code: string): string {
        // Estimate tokens (rough approximation: 1 token ≈ 4 chars)
        if (code.length > this.MAX_CHUNK_SIZE * 4) {
            // Keep relevant HTML structure
            const matches = code.match(/<[^>]+>/g) || [];
            return matches.slice(0, 20).join('\n');
        }
        return code;
    }

    static isWithinLimit(tokensUsed: number): boolean {
        return tokensUsed < this.MAX_TOKENS;
    }
}
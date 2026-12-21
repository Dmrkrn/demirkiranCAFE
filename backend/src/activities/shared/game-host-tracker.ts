/**
 * Her bir oyun oturumu için "oyuna ilk giren oyun sahibi olur" kuralını takip eder.
 * Sahiplik, o oyunun aktif kullanıcıları arasında giriş sırasına göre tutulur.
 * Oyun sahibi oyundan çıkarsa veya bağlantısı koparsa sahiplik otomatik olarak
 * sıradaki en eski katılımcıya devredilir.
 */
export class GameHostTracker {
    private order: string[] = [];

    public join(userId: string): string {
        if (!this.order.includes(userId)) {
            this.order.push(userId);
        }
        return this.order[0];
    }

    public leave(userId: string): string | null {
        this.order = this.order.filter((id) => id !== userId);
        return this.order[0] || null;
    }

    public syncWithActiveUserIds(activeUserIds: Iterable<string>): string | null {
        const activeSet = new Set(activeUserIds);
        this.order = this.order.filter((id) => activeSet.has(id));
        for (const id of activeSet) {
            if (!this.order.includes(id)) {
                this.order.push(id);
            }
        }
        return this.order[0] || null;
    }

    public getHostUserId(): string | null {
        return this.order[0] || null;
    }
}

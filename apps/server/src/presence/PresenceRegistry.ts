export interface PresenceTransition {
  readonly userId: string;
  readonly onlineNow: boolean;
  readonly becameOnline: boolean;
  readonly wentOffline: boolean;
}

/**
 * Multi-socket online presence registry held strictly in memory.
 */
export class PresenceRegistry {
  private readonly socketsByUser = new Map<string, Set<string>>();

  addConnection(userId: string, socketId: string): PresenceTransition {
    const existing = this.socketsByUser.get(userId);
    const wasEmpty = !existing || existing.size === 0;
    const set = existing ?? new Set<string>();
    set.add(socketId);
    this.socketsByUser.set(userId, set);

    return {
      userId,
      onlineNow: true,
      becameOnline: wasEmpty,
      wentOffline: false,
    };
  }

  removeConnection(userId: string, socketId: string): PresenceTransition {
    const existing = this.socketsByUser.get(userId);
    if (!existing) {
      return {
        userId,
        onlineNow: false,
        becameOnline: false,
        wentOffline: false,
      };
    }

    existing.delete(socketId);
    const nowEmpty = existing.size === 0;
    if (nowEmpty) {
      this.socketsByUser.delete(userId);
    }

    return {
      userId,
      onlineNow: !nowEmpty,
      becameOnline: false,
      wentOffline: nowEmpty,
    };
  }

  isOnline(userId: string): boolean {
    const set = this.socketsByUser.get(userId);
    return Boolean(set && set.size > 0);
  }

  getSocketIds(userId: string): readonly string[] {
    return [...(this.socketsByUser.get(userId) ?? [])];
  }

  getOnlineUserCount(): number {
    return this.socketsByUser.size;
  }

  clear(): void {
    this.socketsByUser.clear();
  }
}

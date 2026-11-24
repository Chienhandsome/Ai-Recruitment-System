import { Injectable } from '@nestjs/common';
import { Observable, Subject, filter, interval, map, merge } from 'rxjs';

export interface NotificationStreamEvent {
  userId: string;
  kind: 'created' | 'updated';
  notificationId?: string;
}

export interface SseMessage {
  type?: string;
  data: unknown;
}

const HEARTBEAT_MS = 25_000;

/**
 * In-process fan-out for realtime updates. Replaces Supabase Realtime
 * (postgres_changes) now that notifications live in their own database.
 * One instance is enough for this project; with more than one replica,
 * replace the Subject with Redis pub/sub.
 */
@Injectable()
export class NotificationStreamService {
  private readonly events$ = new Subject<NotificationStreamEvent>();

  emit(event: NotificationStreamEvent) {
    this.events$.next(event);
  }

  streamFor(userId: string): Observable<SseMessage> {
    const userEvents$ = this.events$.pipe(
      filter((event) => event.userId === userId),
      map((event) => ({
        type: 'notification',
        data: { kind: event.kind, notificationId: event.notificationId ?? null },
      })),
    );
    // Heartbeats keep proxies (Caddy) and browsers from closing idle connections.
    const heartbeat$ = interval(HEARTBEAT_MS).pipe(
      map(() => ({ type: 'heartbeat', data: { at: new Date().toISOString() } })),
    );
    return merge(userEvents$, heartbeat$);
  }
}

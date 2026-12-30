// Per-ticket in-memory store for two-person co-signing (`effect: 'cosign'` + `useCosignWatch`).

import { randomBytes } from 'node:crypto';

export type CosignTicketStatus = 'pending' | 'approved' | 'refused' | 'withdrawn' | 'expired';

export interface StoredCosignTicket {
  id: string;
  approver: string;
  sessionId: string;
  toolName: string;
  arguments: Record<string, unknown>;
  status: CosignTicketStatus;
  expiresAt: number;
  createdAt: number;
  result?: string;
}

const DEFAULT_MAX_TICKETS = 500;
const DEFAULT_TTL_MS = 10 * 60 * 1000;

export class CosignStore {
  private readonly tickets = new Map<string, StoredCosignTicket>();
  private readonly maxTickets: number;

  constructor(maxTickets = DEFAULT_MAX_TICKETS) {
    this.maxTickets = maxTickets;
  }

  create(params: {
    sessionId: string;
    toolName: string;
    arguments: Record<string, unknown>;
    approver?: string;
    expiresAt?: number;
    now?: number;
  }): StoredCosignTicket {
    const now = params.now ?? Date.now();
    this.prune(now);

    if (this.tickets.size >= this.maxTickets) {
      const oldestKey = this.tickets.keys().next().value;
      if (oldestKey) {
        this.tickets.delete(oldestKey);
      }
    }

    const id = `cs-${randomBytes(6).toString('hex')}`;
    const ticket: StoredCosignTicket = {
      id,
      approver: params.approver ?? 'Secondary On-Call',
      sessionId: params.sessionId,
      toolName: params.toolName,
      arguments: params.arguments,
      status: 'pending',
      expiresAt: params.expiresAt ?? now + DEFAULT_TTL_MS,
      createdAt: now,
    };
    this.tickets.set(id, ticket);
    return ticket;
  }

  get(id: string, now = Date.now()): StoredCosignTicket | null {
    const ticket = this.tickets.get(id);
    if (!ticket) {
      return null;
    }
    if (ticket.status === 'pending' && now >= ticket.expiresAt) {
      ticket.status = 'expired';
    }
    return ticket;
  }

  approve(id: string, result: string, now = Date.now()): StoredCosignTicket | null {
    const ticket = this.get(id, now);
    if (!ticket || ticket.status !== 'pending') {
      return null;
    }
    ticket.status = 'approved';
    ticket.result = result;
    return ticket;
  }

  refuse(id: string, now = Date.now()): StoredCosignTicket | null {
    const ticket = this.get(id, now);
    if (!ticket || ticket.status !== 'pending') {
      return null;
    }
    ticket.status = 'refused';
    return ticket;
  }

  withdraw(id: string, now = Date.now()): StoredCosignTicket | null {
    const ticket = this.get(id, now);
    if (!ticket || ticket.status !== 'pending') {
      return null;
    }
    ticket.status = 'withdrawn';
    return ticket;
  }

  private prune(now: number): void {
    const staleCutoff = now - 30 * 60 * 1000;
    for (const [id, ticket] of this.tickets.entries()) {
      if (ticket.status === 'pending' && now >= ticket.expiresAt) {
        ticket.status = 'expired';
      }
      if (ticket.createdAt < staleCutoff) {
        this.tickets.delete(id);
      }
    }
  }
}

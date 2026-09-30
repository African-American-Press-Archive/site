/**
 * timing.ts — Collect Server-Timing entries for a request.
 *
 * Workers' clocks only advance across I/O, so these measure time spent waiting
 * on D1/R2/cache, not CPU. That is what we want: I/O dominates request time.
 */

interface Entry {
  name: string;
  dur: number;
  desc?: string;
}

export class Timings {
  private entries: Entry[] = [];
  private readonly t0 = Date.now();

  add(name: string, dur: number, desc?: string): void {
    this.entries.push({ name, dur, desc });
  }

  /** Time a promise under `name` (wall clock, from call to settle). */
  async time<T>(name: string, p: Promise<T>, desc?: string | ((v: T) => string)): Promise<T> {
    const start = Date.now();
    const v = await p;
    this.add(name, Date.now() - start, typeof desc === 'function' ? desc(v) : desc);
    return v;
  }

  /** Time a D1 .all()/.first()-style result that carries meta.duration (SQL time on the database). */
  async d1<T extends { meta?: { duration?: number; rows_read?: number; served_by_region?: string; served_by_primary?: boolean } }>(
    name: string,
    p: Promise<T>,
  ): Promise<T> {
    const start = Date.now();
    const v = await p;
    const m = v.meta ?? {};
    const where = m.served_by_region ? ` ${m.served_by_region}${m.served_by_primary ? ' primary' : ''}` : '';
    this.add(name, Date.now() - start, `sql=${Math.round(m.duration ?? 0)}ms rows=${m.rows_read ?? '?'}${where}`);
    return v;
  }

  header(): string {
    const all = [...this.entries, { name: 'total', dur: Date.now() - this.t0 }];
    return all
      .map((e) => `${e.name};dur=${e.dur}${e.desc ? `;desc="${e.desc.replace(/["\\]/g, '')}"` : ''}`)
      .join(', ');
  }
}

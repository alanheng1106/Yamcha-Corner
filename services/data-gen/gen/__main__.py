"""CLI entry points.

    python -m gen backfill --days 150 --seed 42
    python -m gen advance-day
    python -m gen live --speed 60
    python -m gen reset
    python -m gen samples --days 14        (writes sample CSVs, no DB)
    python -m gen validate                  (runs validate_contract checks)
"""

from __future__ import annotations

import argparse
import json
import sys

from gen.config import DEFAULT_DAYS, DEFAULT_SEED


def cmd_backfill(args) -> None:
    from gen.backfill import run_backfill
    stats = run_backfill(
        days=args.days, seed=args.seed,
        demand_multiplier=args.demand_multiplier,
        write_to_db=not args.dry_run,
    )
    print(json.dumps(stats, indent=2, default=str))


def cmd_advance_day(args) -> None:
    from gen.dynamic import run_advance_day
    stats = run_advance_day(seed=args.seed)
    print(json.dumps(stats, indent=2, default=str))


def cmd_live(args) -> None:
    from gen.dynamic import run_live
    run_live(speed=args.speed, seed=args.seed)


def cmd_reset(args) -> None:
    from gen.db import delete_simulated, get_engine
    deleted = delete_simulated(get_engine())
    print(json.dumps({"deleted": deleted}, indent=2, default=str))


def cmd_samples(args) -> None:
    from gen.samples import write_sample_csvs
    path = write_sample_csvs(days=args.days, seed=args.seed)
    print(f"Sample CSVs written to {path}")


def cmd_validate(args) -> None:
    from scripts.validate_contract import main as validate_main
    sys.exit(validate_main())


def main() -> None:
    parser = argparse.ArgumentParser(prog="gen", description="F&B synthetic data generator")
    sub = parser.add_subparsers(dest="command", required=True)

    p = sub.add_parser("backfill", help="Generate N days of history ending yesterday")
    p.add_argument("--days", type=int, default=DEFAULT_DAYS)
    p.add_argument("--seed", type=int, default=DEFAULT_SEED)
    p.add_argument("--demand-multiplier", type=float, default=1.0)
    p.add_argument("--dry-run", action="store_true", help="Generate but do not write to the DB")
    p.set_defaults(func=cmd_backfill)

    p = sub.add_parser("advance-day", help="Simulate the next day and append it")
    p.add_argument("--seed", type=int, default=DEFAULT_SEED)
    p.set_defaults(func=cmd_advance_day)

    p = sub.add_parser("live", help="Simulate today progressively (speed multiplier)")
    p.add_argument("--speed", type=float, default=60.0)
    p.add_argument("--seed", type=int, default=DEFAULT_SEED)
    p.set_defaults(func=cmd_live)

    p = sub.add_parser("reset", help="Delete ONLY data_source='simulated' rows")
    p.set_defaults(func=cmd_reset)

    p = sub.add_parser("samples", help="Write 14-day sample CSVs (no DB needed)")
    p.add_argument("--days", type=int, default=14)
    p.add_argument("--seed", type=int, default=DEFAULT_SEED)
    p.set_defaults(func=cmd_samples)

    p = sub.add_parser("validate", help="Validate the shared data contract")
    p.set_defaults(func=cmd_validate)

    args = parser.parse_args()
    args.func(args)


if __name__ == "__main__":
    main()

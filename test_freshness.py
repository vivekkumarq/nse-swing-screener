"""Self-checks for freshness.decide(). Run: python test_freshness.py"""
import datetime as dt

from freshness import IST, decide, expected_day

d = dt.date
morning = dt.datetime(2026, 12, 1, 9, 41, tzinfo=IST)   # Tuesday, market hours
evening = dt.datetime(2026, 12, 1, 19, 45, tzinfo=IST)  # Tuesday, after NSE publishes
saturday = dt.datetime(2026, 12, 5, 11, 0, tzinfo=IST)

assert decide(evening, d(2026, 12, 1), (d(2026, 11, 30), True))[0] is True      # NSE ahead of the site: update
assert decide(evening, d(2026, 12, 1), (d(2026, 12, 1), True))[0] is False      # in sync: skip
assert decide(evening, d(2026, 12, 1), (d(2026, 12, 1), False))[0] is True      # same day but unverified: update
assert decide(morning, d(2026, 11, 30), (d(2026, 11, 30), True))[0] is False    # today not published yet: skip
assert decide(evening, None, (d(2026, 11, 30), True))[0] is True                 # NSE down, evening: expect today
assert decide(morning, None, (d(2026, 11, 30), True))[0] is False                # NSE down, morning: yesterday is fine
assert decide(evening, d(2026, 12, 1), None)[0] is True                          # live site unreadable: update
assert expected_day(saturday) == d(2026, 12, 4)                                  # weekend: Friday
print("all checks passed")

"""Unit tests for the pipeline rules (no licensed data needed)."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'pipeline'))

from build import History, POOL_MIN, WINDOW, game_bucket, off_pool_bucket  # noqa: E402
from extract import apply_event, game_of  # noqa: E402


def test_comfort_needs_two_games_in_window():
    h = History()
    h.add('p1', 'Ahri')
    assert not h.on_pool('p1', 'Ahri')
    h.add('p1', 'Ahri')
    assert h.on_pool('p1', 'Ahri')
    assert POOL_MIN == 2


def test_window_forgets_old_games():
    h = History()
    h.add('p1', 'Azir')
    h.add('p1', 'Azir')
    for _ in range(WINDOW - 1):
        h.add('p1', 'Orianna')
    assert not h.on_pool('p1', 'Azir')
    assert h.pool('p1')[0] == {'c': 'Orianna', 'n': WINDOW - 1}
    assert h.total['p1'] == WINDOW + 1


def test_buckets():
    assert [game_bucket(n) for n in (1, 2, 3, 5)] == ['1', '2', '3+', '3+']
    assert [off_pool_bucket(n) for n in (0, 2, 3, 5)] == [0, 2, 3, 3]


def test_draft_correction_removes_latest_matching_action():
    acts = []
    apply_event(acts, 'pick', False, 't1', 'Vi')
    apply_event(acts, 'pick', False, 't1', 'Ahri')
    apply_event(acts, 'pick', True, 't1', 'Vi')
    assert acts == [{'team': 't1', 'kind': 'pick', 'champ': 'Ahri'}]
    apply_event(acts, 'ban', True, 't2', 'Zed')
    assert len(acts) == 1


def test_game_of_prefers_game_with_clock():
    state = {'games': [{'id': 'g1', 'clock': {'currentSeconds': 10}}, {'id': 'g2'}]}
    assert game_of(state)['id'] == 'g1'
    assert game_of({'games': []}) is None

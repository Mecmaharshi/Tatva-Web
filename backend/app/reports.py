"""Reports (ADR 0009) and the data behind the charts (ADR 0010), computed on request from the sessions."""

import uuid
from datetime import date, datetime, time, timedelta

from fastapi import APIRouter, Query
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db import Db
from app.models import StudySession, Subject
from app.records import KOLKATA, today_in_kolkata, utcnow
from app.study import actual_seconds

router = APIRouter(prefix="/api/reports", tags=["reports"])


def week_start(day: date) -> date:
    """The Sunday on or before a day: weeks run Sunday to Saturday."""
    return day - timedelta(days=(day.weekday() + 1) % 7)


class Totals(BaseModel):
    daily_seconds: list[int] = Field(default_factory=lambda: [0] * 7)  # Sunday first
    planned_seconds: int = 0  # the countdown lengths
    countdown_seconds: int = 0  # time studied in those countdowns, overtime included
    stopwatch_seconds: int = 0
    total_seconds: int = 0
    sessions: int = 0


class SubjectWeek(Totals):
    subject_id: uuid.UUID
    name: str
    archived: bool


class WeekReport(BaseModel):
    week_start: date
    days: list[date]
    subjects: list[SubjectWeek]  # only subjects with sessions this week, by name
    totals: Totals


def add(totals: Totals, session: StudySession, day_index: int, now: datetime) -> None:
    studied = actual_seconds(session, now)
    totals.daily_seconds[day_index] += studied
    totals.total_seconds += studied
    totals.sessions += 1
    if session.planned_seconds is None:
        totals.stopwatch_seconds += studied
    else:
        totals.planned_seconds += session.planned_seconds
        totals.countdown_seconds += studied


@router.get("/week")
def week_report(db: Db, start: date | None = None) -> WeekReport:
    """The week containing `start` (default: this week)."""
    first = week_start(start or today_in_kolkata())
    begin = datetime.combine(first, time.min, KOLKATA)
    rows = db.execute(
        select(StudySession, Subject)
        .join(Subject, StudySession.subject_id == Subject.id)
        .where(
            StudySession.deleted_at.is_(None),
            StudySession.started_at >= begin,
            StudySession.started_at < begin + timedelta(days=7),
        )
    )
    now = utcnow()
    totals = Totals()
    by_subject: dict[uuid.UUID, SubjectWeek] = {}
    for session, subject in rows:
        day_index = (session.started_at.astimezone(KOLKATA).date() - first).days
        week = by_subject.setdefault(
            subject.id, SubjectWeek(subject_id=subject.id, name=subject.name, archived=subject.archived_at is not None)
        )
        add(week, session, day_index, now)
        add(totals, session, day_index, now)
    return WeekReport(
        week_start=first,
        days=[first + timedelta(days=i) for i in range(7)],
        subjects=sorted(by_subject.values(), key=lambda week: week.name.lower()),
        totals=totals,
    )


def local_day(session: StudySession) -> date:
    """The Asia/Kolkata day a session counts on: the day it started."""
    return session.started_at.astimezone(KOLKATA).date()


def sessions_between(db: Session, first: date, days: int, subject_id: uuid.UUID | None = None) -> list[StudySession]:
    begin = datetime.combine(first, time.min, KOLKATA)
    query = select(StudySession).where(
        StudySession.deleted_at.is_(None),
        StudySession.started_at >= begin,
        StudySession.started_at < begin + timedelta(days=days),
    )
    if subject_id is not None:
        query = query.where(StudySession.subject_id == subject_id)
    return list(db.scalars(query))


class DayTotals(BaseModel):
    first_day: date  # a Sunday, 52 weeks before this week's
    today: date
    seconds: list[int]  # one per day, from first_day to the Saturday of this week


@router.get("/days")
def daily_totals(db: Db, subject_id: uuid.UUID | None = None) -> DayTotals:
    """Seconds studied per day for the heatmap: 53 weeks ending with this week, optionally one subject."""
    today = today_in_kolkata()
    first = week_start(today) - timedelta(weeks=52)
    seconds = [0] * (53 * 7)
    now = utcnow()
    for session in sessions_between(db, first, len(seconds), subject_id):
        seconds[(local_day(session) - first).days] += actual_seconds(session, now)
    return DayTotals(first_day=first, today=today, seconds=seconds)


class WeekSummary(Totals):
    week_start: date
    subject_seconds: dict[uuid.UUID, int] = Field(default_factory=dict)


@router.get("/weeks")
def weekly_totals(db: Db, weeks: int = Query(default=52, ge=1, le=104)) -> list[WeekSummary]:
    """The last `weeks` Sunday-to-Saturday weeks, oldest first, this week included."""
    first = week_start(today_in_kolkata()) - timedelta(weeks=weeks - 1)
    summaries = [WeekSummary(week_start=first + timedelta(weeks=i)) for i in range(weeks)]
    now = utcnow()
    for session in sessions_between(db, first, weeks * 7):
        offset = (local_day(session) - first).days
        summary = summaries[offset // 7]
        add(summary, session, offset % 7, now)
        summary.subject_seconds[session.subject_id] = (
            summary.subject_seconds.get(session.subject_id, 0) + actual_seconds(session, now)
        )
    return summaries

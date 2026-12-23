"use client"

import { useMemo } from "react"

import { planStatus, type LocalDate, type PlanStatus } from "@euaggelion/reading"

import type { Check, Enrollment } from "./db"
import { checkedReadings, completedDays, enrollmentProgress, scheduleSettings, type Progress } from "./derived"
import { useChecks, useEnrollments, useToday } from "./hooks"

export interface EnrollmentView {
  enrollment: Enrollment
  checks: Check[]
  checked: Map<string, LocalDate>
  completed: Map<number, LocalDate>
  status: PlanStatus
  progress: Progress
}

export function enrollmentView(enrollment: Enrollment, allChecks: readonly Check[], today: LocalDate): EnrollmentView {
  const checks = allChecks.filter((check) => check.enrollmentId === enrollment.id)
  const completed = completedDays(enrollment.days, checks)
  return {
    enrollment,
    checks,
    checked: checkedReadings(checks),
    completed,
    status: planStatus(scheduleSettings(enrollment), completed, today),
    progress: enrollmentProgress(enrollment.days, checks),
  }
}

/** Todos os planos (não removidos) com a situação de hoje. `undefined` enquanto carrega. */
export function usePlanViews(): { views: EnrollmentView[] | undefined; today: LocalDate } {
  const today = useToday()
  const enrollments = useEnrollments()
  const checks = useChecks()
  const views = useMemo(
    () => (enrollments && checks ? enrollments.map((enrollment) => enrollmentView(enrollment, checks, today)) : undefined),
    [enrollments, checks, today],
  )
  return { views, today }
}

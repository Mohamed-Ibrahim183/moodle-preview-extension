import type { GradePreset } from './types'

const QUICK_GRADE_VALUE_RE = /^-?\d+(?:[.,]\d+)?$/
const GRADE_DECIMAL_PLACES = 12

export function createPresetId(): string {
  return `preset_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`
}

function isValidQuickGradeNumber(value: string): boolean {
  return QUICK_GRADE_VALUE_RE.test(value)
}

function clampPercent(value: number): number {
  return Math.min(100, Math.max(0, value))
}

function formatGradeValue(value: number): string {
  if (!Number.isFinite(value)) return '0'
  const rounded = Number(value.toFixed(GRADE_DECIMAL_PLACES))
  if (Object.is(rounded, -0)) return '0'
  return rounded
    .toFixed(GRADE_DECIMAL_PLACES)
    .replace(/\.?0+$/, '')
}

function parseGradeMax(gradeMax: string | undefined): number | undefined {
  if (!gradeMax) return undefined
  const normalized = gradeMax.trim().replace(',', '.')
  if (!isValidQuickGradeNumber(normalized)) return undefined
  const value = Number(normalized)
  return Number.isFinite(value) ? value : undefined
}

export function normalizePresets(list: unknown): GradePreset[] {
  if (!Array.isArray(list)) return []

  const usedIds = new Set<string>()
  const normalized: GradePreset[] = []

  for (const item of list) {
    if (!item || typeof item !== 'object') continue

    const raw = item as Partial<GradePreset>
    const name = typeof raw.name === 'string' ? raw.name.trim() : ''
    if (!name) continue

    const rawPercent = Number(raw.percent)
    const percent = Number.isFinite(rawPercent) ? clampPercent(rawPercent) : 0
    // Whitespace-only comments are treated as empty so Options preview and Moodle writes match.
    const comment = typeof raw.comment === 'string' ? raw.comment.trim() : ''
    const candidateId = typeof raw.id === 'string' ? raw.id.trim() : ''
    const id = candidateId && !usedIds.has(candidateId) ? candidateId : createPresetId()

    usedIds.add(id)
    normalized.push({
      id,
      name,
      percent,
      comment,
    })
  }

  return normalized
}

/** Replace `{name}` in a preset comment with the grader's name (left as-is when unset). */
export function fillPresetComment(comment: string, graderName: string): string {
  const name = graderName.trim()
  if (!name) return comment
  return comment.replace(/\{name\}/gi, () => name)
}

export function gradeFromPercent(
  gradeMax: string | undefined,
  percent: number,
): string | undefined {
  if (!Number.isFinite(percent)) return undefined

  const max = parseGradeMax(gradeMax)
  if (max === undefined) return undefined

  return formatGradeValue((max * percent) / 100)
}

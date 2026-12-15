import shift from '../../recordings/shift.json'
import confirmation from '../../recordings/confirmation.json'
import type { Check } from './check'

// The three public checkpoints share a sample. Keeping them together lets the
// chart move between the same ten buyers without a request or a loading state.
export const recordedCheck = (id: string): Check | undefined => {
  const sample = shift as Check
  if (id === confirmation.id) return { ...sample, ...confirmation } as Check
  if (id === sample.id) return sample
  if (id === sample.group) return { ...sample, id, current: sample.previous!, previous: undefined }
}

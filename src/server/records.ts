import santa from '../../recordings/santa.json'
import trump from '../../recordings/trump.json'
import penguin from '../../recordings/penguin.json'
import shift from '../../recordings/shift.json'
import confirmation from '../../recordings/confirmation.json'
import type { Check } from '../shared/check'
import type { Move } from '../shared/types'

export const recordedCheck = (id: string): Check | undefined => {
  const sample = shift as Check
  if (id === confirmation.id) return { ...sample, ...confirmation } as Check
  if (id === sample.id) return sample
  if (id === sample.group) return { ...sample, id, current: sample.previous!, previous: undefined }
}

export const recording = (id: string): Move | undefined =>
  id === 'santa'
    ? (santa as Move)
    : id === 'trump'
      ? (trump as Move)
      : id === 'penguin'
        ? (penguin as Move)
        : undefined

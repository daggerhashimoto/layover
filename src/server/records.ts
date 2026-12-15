import santa from '../../recordings/santa.json'
import trump from '../../recordings/trump.json'
import penguin from '../../recordings/penguin.json'
import type { Move } from '../shared/types'

export { recordedCheck } from '../shared/recordedCheck'

export const recording = (id: string): Move | undefined =>
  id === 'santa'
    ? (santa as Move)
    : id === 'trump'
      ? (trump as Move)
      : id === 'penguin'
        ? (penguin as Move)
        : undefined

// @vitest-environment jsdom

import { fireEvent, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import Flashcards from '../src/screens/Flashcards.jsx'
import { renderWithMantine } from './renderWithMantine.jsx'

const word = { id: 'one', word: 'rooftops', translation: 'крыши', example: 'Bees visit rooftops.', status: 'learning' }

describe('L11. Состояния сессии карточек', () => {
  it('показывает переход к текстам при пустом словаре', () => {
    const onToTexts = vi.fn()
    const onStart = vi.fn()
    renderWithMantine(<Flashcards vocab={[]} session={null} onToTexts={onToTexts} onStart={onStart} />)

    expect(screen.getByText(/Словарь пуст/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'К текстам' }))
    expect(onToTexts).toHaveBeenCalledOnce()
    expect(onStart).not.toHaveBeenCalled()
  })

  it('предлагает повторить все выученные слова', () => {
    const onStart = vi.fn()
    renderWithMantine(<Flashcards vocab={[{ ...word, status: 'known' }]} session={null} onStart={onStart} />)

    expect(screen.getByText('Все слова в словаре выучены.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Повторить все слова' }))
    expect(onStart).toHaveBeenCalledExactlyOnceWith(true)
  })

  it.each([
    { action: 'Не знаю', answer: false, known: 0 },
    { action: 'Знаю', answer: true, known: 1 },
  ])('после последней карточки «$action» показывает итог $known из 1 и даёт выйти в словарь', ({ action, answer, known }) => {
    const onAnswer = vi.fn()
    const onFinish = vi.fn()
    const props = { vocab: [word], onAnswer, onFinish }
    const { rerender } = renderWithMantine(
      <Flashcards {...props} session={{ queue: [word.id], answered: 0, known: 0 }} />,
    )
    expect(screen.getByText('1 / 1')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: action, exact: true }))
    expect(onAnswer).toHaveBeenCalledExactlyOnceWith(word.id, answer)

    rerender(<Flashcards {...props} session={{ queue: [], answered: 1, known }} />)
    expect(screen.getByText('Сессия завершена')).toBeTruthy()
    expect(screen.getByText(known + ' из 1')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'В словарь' }))
    expect(onFinish).toHaveBeenCalledOnce()
  })
})

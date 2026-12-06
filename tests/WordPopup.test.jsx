// @vitest-environment jsdom

import { fireEvent, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import WordPopup from '../src/components/WordPopup.jsx'
import { renderWithMantine } from './renderWithMantine.jsx'

const word = 'rooftops'
const example = 'Bees visit rooftops.'

describe('A4. Переводы в попапе слова', () => {
  it('оставляет кнопку выключенной, когда перевод содержит только пробелы', () => {
    const onAdd = vi.fn()
    renderWithMantine(<WordPopup word={word} example={example} onAdd={onAdd} />)

    fireEvent.change(screen.getByRole('textbox', { name: 'Ваш перевод' }), { target: { value: '   ' } })
    const button = screen.getByRole('button', { name: 'В словарь' })
    expect(button.disabled).toBe(true)
    fireEvent.submit(button.form)
    expect(onAdd).not.toHaveBeenCalled()
  })

  it('передаёт свой перевод без внешних пробелов и предложение из текста', () => {
    const onAdd = vi.fn()
    renderWithMantine(<WordPopup word={word} example={example} onAdd={onAdd} />)

    fireEvent.change(screen.getByRole('textbox', { name: 'Ваш перевод' }), { target: { value: '  крыши  ' } })
    fireEvent.click(screen.getByRole('button', { name: 'В словарь' }))

    expect(onAdd).toHaveBeenCalledTimes(1)
    expect(onAdd).toHaveBeenCalledWith('крыши', example)
  })

  it('использует готовые перевод и пример подсвеченного слова', () => {
    const entry = { translation: 'крыши', example: 'Solar panels cover the rooftops.' }
    const onAdd = vi.fn()
    renderWithMantine(<WordPopup word={word} example={example} entry={entry} onAdd={onAdd} />)

    expect(screen.getByText(entry.translation)).toBeTruthy()
    expect(screen.getByText(entry.example)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'В словарь' }))

    expect(onAdd).toHaveBeenCalledTimes(1)
    expect(onAdd).toHaveBeenCalledWith(entry.translation, entry.example)
  })
})

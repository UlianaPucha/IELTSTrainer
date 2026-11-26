import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { Button, Card, ColorSwatch, Progress, Text, ThemeIcon, Title } from '@mantine/core'
import BottomBar from '../components/BottomBar.jsx'

// Перевод длиннее этого числа символов набирается мельче (20 px вместо 28 px).
const LONG_TRANSLATION = 40

export default function Flashcards({ vocab, session, disabled, onStart, onAnswer, onFinish, onToTexts }) {
  const [flippedWord, setFlippedWord] = useState(null)
  const autoStarted = useRef(false)

  // Слова, удалённые из словаря, из колоды выпадают.
  const byId = new Map(vocab.map((w) => [w.id, w]))
  const remaining = session?.queue.filter((id) => byId.has(id)) ?? []
  const active = Boolean(remaining.length || session?.answered)
  const hasLearning = vocab.some((w) => w.status === 'learning')
  const startLearning = useEffectEvent(() => onStart(false))

  useEffect(() => {
    if (!active && hasLearning && !disabled && !autoStarted.current) {
      autoStarted.current = true
      startLearning()
    }
  }, [active, hasLearning, disabled])

  if (vocab.length === 0) {
    return (
      <section>
        <div className="toolbar">
          <Title order={1}>Карточки</Title>
        </div>
        <Card className="empty">
          <Text c="dimmed" mb={16}>
            Словарь пуст — повторять пока нечего. Добавьте слова из текстов.
          </Text>
          <Button variant="secondary-on-surface" disabled={disabled} onClick={onToTexts}>
            К текстам
          </Button>
        </Card>
      </section>
    )
  }

  if (!active) {
    return (
      <section>
        <div className="toolbar">
          <Title order={1}>Карточки</Title>
        </div>
        <Card className="empty">
          <Title order={3}>{hasLearning ? 'Повторение слов' : 'Все слова в словаре выучены.'}</Title>
          {!hasLearning && (
            <Text c="dimmed" mt={8} mb={20}>
              Можно повторить их ещё раз или добавить новые слова из текстов.
            </Text>
          )}
          <div className="actions" style={{ justifyContent: 'center' }}>
            <Button variant="primary" disabled={disabled} onClick={() => onStart(!hasLearning)}>
              {hasLearning ? 'Начать повторение' : 'Повторить все слова'}
            </Button>
            <Button variant="secondary-on-surface" disabled={disabled} onClick={onToTexts}>
              К текстам
            </Button>
          </div>
        </Card>
      </section>
    )
  }

  const { answered, known } = session
  const total = answered + remaining.length

  if (remaining.length === 0) {
    const unknown = answered - known
    const percent = Math.round((known / answered) * 100)
    return (
      <section>
        <Card className="summary">
          <ThemeIcon
            size={52}
            radius="xl"
            style={{ background: 'var(--success-soft)', color: 'var(--success-text)' }}
            aria-hidden="true"
          >
            <span style={{ fontSize: 24, fontWeight: 700 }}>✓</span>
          </ThemeIcon>
          <Title order={3}>Сессия завершена</Title>
          <div className="score-display">
            {known} из {answered}
          </div>
          <Text c="dimmed" mt={6}>
            слов вы знаете
          </Text>
          <Progress.Root
            size={10}
            radius="xl"
            className="progress"
            style={{ background: 'var(--error-soft)' }}
            role="img"
            aria-label={`Знаю ${known}, не знаю ${unknown}`}
          >
            <Progress.Section value={percent} color="var(--success)" />
          </Progress.Root>
          <div className="legend">
            <span>
              <ColorSwatch color="var(--success)" size={8} withShadow={false} /> знаю {known}
            </span>
            <span>
              <ColorSwatch color="var(--error)" size={8} withShadow={false} /> не знаю {unknown}
            </span>
          </div>
          <Button
            variant="primary"
            disabled={disabled}
            onClick={onFinish}
          >
            В словарь
          </Button>
        </Card>
      </section>
    )
  }

  const card = byId.get(remaining[0])
  const flipped = flippedWord === card.id

  return (
    <section>
      <div className="toolbar cards-head">
        <Title order={1}>Карточки</Title>
        <Text c="dimmed">
          {answered + 1} / {total}
        </Text>
      </div>

      {/* key по id: новая карточка появляется сразу лицом вверх, без обратного переворота */}
      <div key={card.id} className="flashcard" onClick={() => setFlippedWord(flipped ? null : card.id)}>
        <div className={flipped ? 'flashcard-inner flipped' : 'flashcard-inner'}>
          <div className="face front">
            <div className="flash-word" lang="en">
              {card.word}
            </div>
            <Text size="sm" c="dimmed">
              Нажмите, чтобы перевернуть
            </Text>
          </div>
          <div className="face back">
            <div className={card.translation.length > LONG_TRANSLATION ? 'flash-word long' : 'flash-word'}>
              {card.translation}
            </div>
            <Text size="sm" c="dimmed" className="example" lang="en">
              {card.example}
            </Text>
          </div>
        </div>
      </div>

      <BottomBar mode="cards" split="always">
        <Button disabled={disabled} onClick={() => onAnswer(card.id, false)}>Не знаю</Button>
        <Button disabled={disabled} variant="primary" onClick={() => onAnswer(card.id, true)}>
          Знаю
        </Button>
      </BottomBar>
    </section>
  )
}

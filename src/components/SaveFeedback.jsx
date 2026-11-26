import { Button, Group, Stack, Text } from '@mantine/core'

export default function SaveFeedback({ pending, error, message, onRetry, onDismiss }) {
  const canRetry = Boolean(error && onRetry)
  const canDismiss = Boolean(!pending && onDismiss)
  return (
    <Stack gap="xs" className={error ? 'form-error save-feedback' : 'save-feedback'}>
      <Text size="sm" role={error ? 'alert' : 'status'}>
        {error || message || (pending ? 'Сохраняем…' : '')}
      </Text>
      {(canRetry || canDismiss) && (
        <Group gap="xs">
          {canRetry && <Button onClick={onRetry}>Повторить</Button>}
          {canDismiss && <Button variant={error ? 'secondary' : 'nav'} onClick={onDismiss}>Закрыть</Button>}
        </Group>
      )}
    </Stack>
  )
}

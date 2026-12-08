import { Button, Group, Stack, Text } from '@mantine/core'

export default function SaveFeedback({ error, message, onRetry, onDismiss }) {
  return (
    <Stack gap="xs" className={error ? 'form-error save-feedback' : 'save-feedback'}>
      <Text size="sm" role={error ? 'alert' : 'status'}>
        {error || message}
      </Text>
      {(onRetry || onDismiss) && (
        <Group gap="xs">
          {onRetry && <Button onClick={onRetry}>Повторить</Button>}
          {onDismiss && <Button variant={error ? 'secondary' : 'nav'} onClick={onDismiss}>Закрыть</Button>}
        </Group>
      )}
    </Stack>
  )
}

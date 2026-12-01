// @vitest-environment jsdom
import { render, screen } from '@testing-library/react'
import { expect, test } from 'vitest'
import App from '../../src/App'

test('renders the app title', () => {
  render(<App />)
  expect(screen.getByText('Database Practice')).toBeInTheDocument()
})

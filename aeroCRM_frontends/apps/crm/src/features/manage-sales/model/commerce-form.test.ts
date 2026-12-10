import { isCommerceQuantity } from '@/entities/sales/model/commerce.contract'
import { describe, expect, it } from 'vitest'
import {
	moneyInput,
	parseMoneyInput,
	quantityInput
} from './commerce-form'
import { salesMoney } from '@/shared/lib/sales-money'

describe('commerce amount input and formatting', () => {
	it('preserves the last kopeck at the numeric limit through editing and display', () => {
		const maximum = '90071992547409.91'
		expect(parseMoneyInput(maximum)).toBe(Number.MAX_SAFE_INTEGER)
		expect(moneyInput(Number.MAX_SAFE_INTEGER)).toBe(maximum)
		expect(salesMoney(Number.MAX_SAFE_INTEGER).replace(/\s/g, '')).toBe(
			'90071992547409,91₽'
		)
		expect(() => parseMoneyInput('90071992547409.92')).toThrow()
	})
})

describe('commerce deal quantity input', () => {
	it.each([
		['1', '1.000'],
		['1,5', '1.500'],
		['1,25', '1.250'],
		['1.25', '1.250'],
		['1.234', '1.234']
	])('normalizes %s to the API quantity contract', (input, expected) => {
		const quantity = quantityInput(input)

		expect(quantity).toBe(expected)
		expect(isCommerceQuantity(quantity)).toBe(true)
	})

	it.each(['0', '0.000', '-1', '-0,5', '1.2345', '1,2345'])(
		'rejects invalid quantity %s',
		input => {
			expect(() => quantityInput(input)).toThrow()
		}
	)
})

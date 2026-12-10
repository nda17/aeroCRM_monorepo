export const salesAmountError =
	'Введите сумму от 0 до 90 071 992 547 409,91 ₽. После запятой можно указать до двух цифр.'

export function parseRublesToMinor(value: string): number | null {
	const parts =
		/^(\d{1,14}|\d{1,3}(?:[ \u00a0\u202f]\d{3}){1,4})(?:[.,](\d{1,2}))?$/.exec(
			value.trim()
		)
	if (!parts) return null
	const whole = parts[1].replace(/[ \u00a0\u202f]/g, '')
	const amount =
		BigInt(whole) * 100n + BigInt((parts[2] ?? '').padEnd(2, '0'))
	return amount <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(amount) : null
}

export function rublesInput(minor: number): string {
	const amount = BigInt(minor)
	return `${amount / 100n}.${(amount % 100n).toString().padStart(2, '0')}`
}

export function salesMoney(value: number | string): string {
	const amount = BigInt(value)
	const absolute = amount < 0n ? -amount : amount
	const rubles = (absolute / 100n).toLocaleString('ru-RU')
	const kopecks = (absolute % 100n).toString().padStart(2, '0')
	return `${amount < 0n ? '−' : ''}${rubles},${kopecks} ₽`
}

// A report keeps JSON numbers for all safely representable sums.
export function isSalesAggregate(
	value: unknown
): value is string | number {
	return (
		(typeof value === 'number' &&
			Number.isSafeInteger(value) &&
			value >= 0) ||
		(typeof value === 'string' &&
			/^[1-9]\d{15,31}$/.test(value) &&
			BigInt(value) > BigInt(Number.MAX_SAFE_INTEGER))
	)
}

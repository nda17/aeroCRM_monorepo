import {
	parseRublesToMinor,
	rublesInput,
	salesAmountError
} from '@/shared/lib/sales-money'

export const moneyInput = (minor: number | null) =>
	minor === null ? '' : rublesInput(minor)

export const parseMoneyInput = (
	input: string,
	optional = false
): number | null => {
	if (!input.trim() && optional) return null
	const minor = parseRublesToMinor(input)
	if (minor === null) throw new Error(salesAmountError)
	return minor
}

export const quantityInput = (input: string) => {
	const value = input.trim().replace(',', '.')
	if (
		!/^(?:0|[1-9]\d{0,8})(?:\.\d{1,3})?$/.test(value) ||
		Number(value) <= 0
	)
		throw new Error(
			'Количество должно быть больше нуля, до трёх знаков после запятой.'
		)
	const [whole, fraction = ''] = value.split('.')
	return `${whole}.${fraction.padEnd(3, '0')}`
}

export const commerceFormError = (error: unknown) =>
	error instanceof Error ? error.message : 'Проверьте введённые данные.'

export const downloadCommerceBlob = (blob: Blob, filename: string) => {
	const url = URL.createObjectURL(blob)
	const link = document.createElement('a')
	try {
		link.href = url
		link.download = filename
		document.body.appendChild(link)
		link.click()
	} finally {
		link.remove()
		window.setTimeout(() => URL.revokeObjectURL(url), 1000)
	}
}

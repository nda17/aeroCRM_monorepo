import { describe, expect, it } from 'vitest'
import {
	parseCommerceCatalogItem,
	parseCommerceQuote,
	parseDealCommerce,
	parseManagedPipelines,
	parsePipelineNextActionTemplates
} from './commerce.contract'

const workspaceId = '11111111-1111-4111-8111-111111111111'
const dealId = '22222222-2222-4222-8222-222222222222'
const itemId = '33333333-3333-4333-8333-333333333333'
const stageId = '44444444-4444-4444-8444-444444444444'
const date = '2026-09-05T10:00:00.000Z'
const catalogItem = {
	id: itemId,
	workspaceId,
	code: 'ITEM-1',
	kind: 'PRODUCT',
	name: 'Чай',
	unit: 'шт.',
	basePriceMinor: 0,
	version: 1,
	archivedAt: null,
	createdAt: date,
	updatedAt: date
}
const pipeline = {
	id: itemId,
	workspaceId,
	name: 'Продажи',
	version: 1,
	templateKey: 'custom',
	templateVersion: 1,
	stages: [
		{ id: stageId, key: 'new', name: 'Новая', position: 1, state: 'OPEN' },
		{
			id: '55555555-5555-4555-8555-555555555555',
			key: 'won',
			name: 'Успешно',
			position: 2,
			state: 'WON'
		},
		{
			id: '66666666-6666-4666-8666-666666666666',
			key: 'lost',
			name: 'Отказ',
			position: 3,
			state: 'LOST'
		}
	]
}
const line = {
	id: '77777777-7777-4777-8777-777777777777',
	catalogItemId: itemId,
	kind: 'PRODUCT',
	name: 'Чай',
	unit: 'шт.',
	quantity: '1.000',
	unitPriceMinor: 125,
	discountMinor: 25,
	totalMinor: 100
}
const dealCommerce = {
	schemaVersion: 1,
	dealId,
	dealVersion: 3,
	mode: 'LINES',
	amountMinor: 100,
	items: [line]
}
const quote = {
	id: '88888888-8888-4888-8888-888888888888',
	dealId,
	version: 1,
	snapshot: {
		schemaVersion: 1,
		quoteVersion: 1,
		dealVersion: 3,
		dealId,
		sellerName: 'Исполнитель',
		sellerDetails: 'ИНН\t123\nАдрес: Москва',
		customerName: 'Клиент',
		customerDetails: 'Адрес доставки\nМосква',
		dealTitle: 'Монтаж',
		currency: 'RUB',
		amountMinor: 100,
		lines: [
			{
				id: line.id,
				kind: line.kind,
				name: line.name,
				unit: line.unit,
				quantity: line.quantity,
				unitPriceMinor: line.unitPriceMinor,
				discountMinor: line.discountMinor,
				totalMinor: line.totalMinor
			}
		]
	},
	createdBySubject: 'actor',
	createdAt: date
}

describe('commerce exact contracts', () => {
	it('accepts an exact workspace and pipeline scoped stage template response', () => {
		const response = {
			schemaVersion: 1,
			workspaceId,
			pipelineId: itemId,
			pipelineVersion: 4,
			items: [
				{ stageId, template: { title: 'Позвонить', delayHours: 24 } },
				{
					stageId: '55555555-5555-4555-8555-555555555555',
					template: null
				}
			]
		}
		expect(
			parsePipelineNextActionTemplates(response, workspaceId, itemId)
		).toEqual(response)
	})
	it.each([
		{
			schemaVersion: 2,
			workspaceId,
			pipelineId: itemId,
			pipelineVersion: 1,
			items: []
		},
		{
			schemaVersion: 1,
			workspaceId: dealId,
			pipelineId: itemId,
			pipelineVersion: 1,
			items: []
		},
		{
			schemaVersion: 1,
			workspaceId,
			pipelineId: dealId,
			pipelineVersion: 1,
			items: []
		},
		{
			schemaVersion: 1,
			workspaceId,
			pipelineId: itemId,
			pipelineVersion: 0,
			items: []
		},
		{
			schemaVersion: 1,
			workspaceId,
			pipelineId: itemId,
			pipelineVersion: 1,
			items: [{ stageId, template: { title: ' Действие', delayHours: 1 } }]
		},
		{
			schemaVersion: 1,
			workspaceId,
			pipelineId: itemId,
			pipelineVersion: 1,
			items: [
				{ stageId, template: { title: 'Действие\u0001', delayHours: 1 } }
			]
		},
		{
			schemaVersion: 1,
			workspaceId,
			pipelineId: itemId,
			pipelineVersion: 1,
			items: [
				{ stageId, template: { title: 'Действие', delayHours: 2161 } }
			]
		},
		{
			schemaVersion: 1,
			workspaceId,
			pipelineId: itemId,
			pipelineVersion: 1,
			items: [
				{
					stageId,
					template: { title: 'Действие', delayHours: 1, extra: true }
				}
			]
		},
		{
			schemaVersion: 1,
			workspaceId,
			pipelineId: itemId,
			pipelineVersion: 1,
			items: [{ stageId, template: null, extra: true }]
		},
		{
			schemaVersion: 1,
			workspaceId,
			pipelineId: itemId,
			pipelineVersion: 1,
			items: [
				{ stageId, template: null },
				{ stageId, template: null }
			]
		}
	])('rejects malformed next-action template responses', value => {
		expect(
			parsePipelineNextActionTemplates(value, workspaceId, itemId)
		).toBeNull()
	})

	it('accepts strict tenant-bound managed pipelines', () => {
		expect(
			parseManagedPipelines(
				{ schemaVersion: 1, workspaceId, items: [pipeline] },
				workspaceId
			)
		).toEqual([pipeline])
	})
	it.each([
		{
			schemaVersion: 1,
			workspaceId,
			items: [{ ...pipeline, extra: true }]
		},
		{
			schemaVersion: 1,
			workspaceId,
			items: [
				{
					...pipeline,
					stages: [
						{ ...pipeline.stages[0], extra: true },
						...pipeline.stages.slice(1)
					]
				}
			]
		},
		{
			schemaVersion: 1,
			workspaceId,
			items: [{ ...pipeline, stages: pipeline.stages.slice(0, 2) }]
		},
		{
			schemaVersion: 1,
			workspaceId,
			items: [
				{
					...pipeline,
					stages: [
						pipeline.stages[0],
						pipeline.stages[0],
						pipeline.stages[2]
					]
				}
			]
		},
		{ schemaVersion: 1, workspaceId: itemId, items: [pipeline] },
		{
			schemaVersion: 1,
			workspaceId,
			items: [{ ...pipeline, workspaceId: itemId }]
		},
		{ schemaVersion: 1, workspaceId, items: [pipeline, pipeline] },
		{ schemaVersion: 2, workspaceId, items: [pipeline] },
		{ schemaVersion: 1, workspaceId, items: [{ ...pipeline, stages: [] }] }
	])('rejects malformed pipeline envelopes or rows', value => {
		expect(parseManagedPipelines(value, workspaceId)).toBeNull()
	})

	it('distinguishes a zero price from a missing nullable price', () => {
		expect(parseCommerceCatalogItem(catalogItem, workspaceId)).toEqual(
			catalogItem
		)
		expect(
			parseCommerceCatalogItem(
				{ ...catalogItem, basePriceMinor: null },
				workspaceId
			)?.basePriceMinor
		).toBeNull()
	})
	it.each([
		{ ...catalogItem, extra: true },
		{ ...catalogItem, workspaceId: dealId },
		{ ...catalogItem, id: dealId },
		{ ...catalogItem, basePriceMinor: -1 },
		{ ...catalogItem, basePriceMinor: Number.MAX_SAFE_INTEGER + 1 },
		{ ...catalogItem, basePriceMinor: 1.5 },
		{ ...catalogItem, version: 0 },
		{ ...catalogItem, archivedAt: 'yesterday' },
		Object.fromEntries(
			Object.entries(catalogItem).filter(
				([key]) => key !== 'basePriceMinor'
			)
		)
	])(
		'rejects catalog price overflow, bad scope, or invalid shape',
		value => {
			expect(
				parseCommerceCatalogItem(value, workspaceId, itemId)
			).toBeNull()
		}
	)

	it('accepts bound deal lines with validated money and quantity', () => {
		expect(parseDealCommerce(dealCommerce, dealId)).toEqual(dealCommerce)
	})
	it('accepts bounded multiline quote details and rejects unsupported controls', () => {
		expect(parseCommerceQuote(quote, dealId)?.snapshot).toMatchObject({
			sellerDetails: 'ИНН\t123\nАдрес: Москва',
			customerDetails: 'Адрес доставки\nМосква'
		})
		expect(
			parseCommerceQuote(
				{
					...quote,
					snapshot: { ...quote.snapshot, sellerDetails: `bad\u0001text` }
				},
				dealId
			)
		).toBeNull()
		expect(
			parseCommerceQuote(
				{
					...quote,
					snapshot: {
						...quote.snapshot,
						customerDetails: 'x'.repeat(1001)
					}
				},
				dealId
			)
		).toBeNull()
	})
	it.each([
		{ ...dealCommerce, extra: true },
		{ ...dealCommerce, dealId: itemId },
		{ ...dealCommerce, amountMinor: Number.MAX_SAFE_INTEGER + 1 },
		{ ...dealCommerce, dealVersion: 0 },
		{ ...dealCommerce, items: [{ ...line, extra: true }] },
		{ ...dealCommerce, items: [{ ...line, id: itemId }, line] },
		{ ...dealCommerce, items: [{ ...line, quantity: '1.2' }] },
		{ ...dealCommerce, items: [{ ...line, quantity: '01.000' }] },
		{ ...dealCommerce, items: [{ ...line, quantity: '0.000' }] },
		{ ...dealCommerce, items: [{ ...line, quantity: '1.0000' }] },
		{
			...dealCommerce,
			items: [{ ...line, unitPriceMinor: Number.MAX_SAFE_INTEGER + 1 }]
		},
		{ ...dealCommerce, items: [{ ...line, discountMinor: 126 }] },
		{ ...dealCommerce, items: [{ ...line, totalMinor: 99 }] },
		{ ...dealCommerce, mode: 'MANUAL' },
		{ ...dealCommerce, amountMinor: 99 }
	])('rejects malformed deal binding, amounts, and quantities', value => {
		expect(parseDealCommerce(value, dealId)).toBeNull()
	})
	it('accepts manual zero amount and empty lines', () => {
		expect(
			parseDealCommerce(
				{ ...dealCommerce, mode: 'MANUAL', amountMinor: 0, items: [] },
				dealId
			)
		).toMatchObject({ mode: 'MANUAL', amountMinor: 0, items: [] })
	})
})

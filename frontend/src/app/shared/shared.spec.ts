import { TestBed } from '@angular/core/testing'
import { I18nService } from '../core/i18n.service'
import { NotifyService } from '../core/notify.service'
import { RpcService } from '../core/rpc.service'
import { Autocomplete } from './autocomplete'
import { BugsCard } from './bugs-card'
import { DurationInput, formatDuration, joinDuration, splitDuration } from './duration'
import { PropertiesCard, groupProperties, parseProperty } from './properties-card'
import { ServerClock } from '../layout/clock'
import { sendToOpener } from '../core/popup.service'
import { isInternal } from './app-link'
import { toCsv } from './table-export'
import { Column, buildForest, flatten, sortRows } from './table-model'
import { uniqueTags } from './tags-card'

describe('table', () => {
  const rows = [
    { id: 1, parent: 99 }, { id: 2, parent: 1 }, { id: 3, parent: null }, { id: 4, parent: 2 }, { id: 5, parent: 5 }
  ]

  it('rows whose parent is missing are at the top', () => {
    expect(buildForest(rows).roots.map(row => row.id)).toEqual([1, 3, 5])
  })

  it('shows only children of expanded rows', () => {
    const forest = buildForest(rows)
    const show = (ids: number[]) => flatten(forest.roots, forest, id => ids.includes(id)).map(v => [v.row.id, v.depth])
    expect(show([])).toEqual([[1, 0], [3, 0], [5, 0]])
    expect(show([1])).toEqual([[1, 0], [2, 1], [3, 0], [5, 0]])
    expect(show([1, 2])).toEqual([[1, 0], [2, 1], [4, 2], [3, 0], [5, 0]])
  })

  it('sorts by text or number, without changing the original', () => {
    const text: Column<{ id: number }> = { key: 'id', label: '', text: row => String(row.id) }
    const items = [{ id: 10 }, { id: 9 }]
    expect(sortRows(items, text, true).map(i => i.id)).toEqual([10, 9])
    expect(sortRows(items, { ...text, sortBy: row => row.id }, true).map(i => i.id)).toEqual([9, 10])
    expect(sortRows(items, { ...text, sortBy: row => row.id }, false).map(i => i.id)).toEqual([10, 9])
    expect(items[0].id).toBe(10)
  })

  it('escapes CSV', () => {
    expect(toCsv([['a', 'b"c'], ['d,e', 'f\ng']])).toBe('﻿"a","b""c"\r\n"d,e","f\ng"\r\n')
  })
})

it('clock shows the time of the server', () => {
  const clock = new ServerClock('2026-01-02T23:58:00', 1000)
  expect(clock.time(1000)).toBe('23:58')
  expect(clock.time(1000 + 7 * 60_000)).toBe('0:05')
})

it('only the pages of this application are internal', () => {
  expect(isInternal('/plan/1/')).toBe(true)
  expect(isInternal('/case/1/')).toBe(true)
  expect(isInternal('/cases/search/')).toBe(true)
  expect(isInternal('/runs/1/')).toBe(false)
  expect(isInternal('/casework/')).toBe(false)
  expect(isInternal('https://example.com/plan/')).toBe(false)
})

describe('sendToOpener', () => {
  it('passes the IDs and the window', () => {
    const addTestCases = vi.fn()
    const win = { opener: { addTestCases } } as unknown as Window
    expect(sendToOpener([1, 2], win)).toBe(true)
    expect(addTestCases).toHaveBeenCalledWith([1, 2], win)
  })
  it('no opener', () => {
    expect(sendToOpener([1], { opener: null } as unknown as Window)).toBe(false)
    expect(sendToOpener([1], { opener: { closed: true } } as unknown as Window)).toBe(false)
    expect(sendToOpener([1], { opener: {} } as unknown as Window)).toBe(false)
  })
  it('never throws', () => {
    const win = { get opener() { throw new Error('cross-origin') } } as unknown as Window
    expect(sendToOpener([1], win)).toBe(false)
  })
})

it('tags are unique', () => {
  expect(uniqueTags([{ id: 2, name: 'b' }, { id: 1, name: 'a' }, { id: 2, name: 'b' }]))
    .toEqual([{ id: 1, name: 'a' }, { id: 2, name: 'b' }])
})

describe('duration', () => {
  it('splits and joins', () => {
    expect(splitDuration(93784)).toEqual({ days: 1, hours: 2, minutes: 3, seconds: 4 })
    expect(splitDuration(null)).toEqual({ days: 0, hours: 0, minutes: 0, seconds: 0 })
    expect(joinDuration({ days: 1, hours: 2, minutes: 3, seconds: 4 })).toBe(93784)
    expect(joinDuration({ days: 0, hours: 0, minutes: 0, seconds: 0 })).toBeNull()
    expect(joinDuration({ days: -1, hours: 1.5, minutes: NaN, seconds: 5 })).toBe(5)
  })
  it('formats', () => {
    expect(formatDuration(null)).toBe('-')
    expect(formatDuration(0)).toBe('-')
    expect(formatDuration(3600)).toBe('01:00:00')
    expect(formatDuration(93784)).toBe('1d 02:03:04')
  })
})

describe('properties', () => {
  it('groups by name in the order of appearance', () => {
    expect(groupProperties([{ id: 1, name: 'os', value: 'linux' }, { id: 2, name: 'arch', value: 'x86' },
      { id: 3, name: 'os', value: 'mac' }])).toEqual([
      { name: 'os', values: [{ id: 1, value: 'linux' }, { id: 3, value: 'mac' }] },
      { name: 'arch', values: [{ id: 2, value: 'x86' }] }])
  })
  it('parses name=value', () => {
    expect(parseProperty(' os = linux ')).toEqual({ name: 'os', value: 'linux' })
    expect(parseProperty('url=a=b')).toEqual({ name: 'url', value: 'a=b' })
    expect(parseProperty('os')).toBeNull()
    expect(parseProperty('=x')).toBeNull()
    expect(parseProperty('os= ')).toBeNull()
  })
})

describe('shared cards', () => {
  const settle = async (fixture: { whenStable: () => Promise<unknown> }) => {
    await fixture.whenStable()
    await new Promise(r => setTimeout(r))
  }

  function setup(call: (method: string, params: unknown) => Promise<unknown>) {
    const rpc = vi.fn(call)
    const error = vi.fn()
    TestBed.configureTestingModule({
      providers: [
        { provide: RpcService, useValue: { call: rpc } },
        { provide: I18nService, useValue: { t: (text: string) => text } },
        { provide: NotifyService, useValue: { failure: vi.fn(), error } }
      ]
    })
    return { rpc, error }
  }

  it('properties: invalid input makes no RPC call, add and remove reload the list', async () => {
    let rows = [{ id: 1, case: 5, name: 'os', value: 'linux' }]
    const { rpc, error } = setup(async method => method === 'TestCase.properties' ? rows : null)
    const fixture = TestBed.createComponent(PropertiesCard)
    fixture.componentRef.setInput('model', 'TestCase')
    fixture.componentRef.setInput('attr', 'case')
    fixture.componentRef.setInput('objectId', 5)
    fixture.componentRef.setInput('canAdd', true)
    fixture.componentRef.setInput('canRemove', true)
    await settle(fixture)
    const loads = () => rpc.mock.calls.filter(([method]) => method === 'TestCase.properties').length
    expect(rpc).toHaveBeenCalledWith('TestCase.properties', { case: 5 })
    expect(loads()).toBe(1)

    await fixture.componentInstance.add('nonsense')
    expect(error).toHaveBeenCalled()
    expect(rpc.mock.calls.length).toBe(1)

    rows = [...rows, { id: 2, case: 5, name: 'arch', value: 'x86' }]
    await fixture.componentInstance.add('arch = x86')
    expect(rpc).toHaveBeenCalledWith('TestCase.add_property', [5, 'arch', 'x86'])
    expect(loads()).toBe(2)
    expect(fixture.componentInstance.groups().map(g => g.name)).toEqual(['os', 'arch'])

    await fixture.componentInstance.removeValue(2)
    expect(rpc).toHaveBeenCalledWith('TestCase.remove_property', { pk: 2 })
    await fixture.componentInstance.removeProperty('os')
    expect(rpc).toHaveBeenCalledWith('TestCase.remove_property', { case: 5, name: 'os' })
    expect(loads()).toBe(4)
  })

  it('bugs: details are fetched once per URL', async () => {
    const { rpc } = setup(async method => method === 'TestExecution.get_links'
      ? [{ id: 1, url: 'http://x/1' }, { id: 2, url: 'http://x/2' }]
      : { title: 'T', description: '<p>D</p>' })
    const fixture = TestBed.createComponent(BugsCard)
    fixture.componentRef.setInput('query', { execution: 3 })
    await settle(fixture)
    expect(rpc).toHaveBeenCalledWith('TestExecution.get_links', { execution: 3 })
    const details = () => rpc.mock.calls.filter(([method]) => method === 'Bug.details')
    await fixture.componentInstance.toggle('http://x/1')
    await fixture.componentInstance.toggle('http://x/1')
    await fixture.componentInstance.toggle('http://x/1')
    expect(details().length).toBe(1)
    expect(fixture.componentInstance.details().get('http://x/1')).toEqual({ title: 'T', description: '<p>D</p>' })
    await fixture.componentInstance.toggle('http://x/2')
    expect(details().length).toBe(2)
  })
})

describe('shared cards: races and typing', () => {
  function deferred<T>() {
    let resolve!: (value: T) => void
    let reject!: (reason: unknown) => void
    const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej })
    return { promise, resolve, reject }
  }
  const settle = async (fixture: { whenStable: () => Promise<unknown> }) => {
    await fixture.whenStable()
    await new Promise(r => setTimeout(r))
  }
  function setup(call: (method: string, params: unknown) => Promise<unknown>) {
    const rpc = vi.fn(call)
    TestBed.configureTestingModule({
      providers: [
        { provide: RpcService, useValue: { call: rpc } },
        { provide: I18nService, useValue: { t: (text: string) => text } },
        { provide: NotifyService, useValue: { failure: vi.fn(), error: vi.fn() } }
      ]
    })
    return rpc
  }

  it('properties: a stale response is ignored and the rows are cleared when the object changes', async () => {
    const pending = new Map<number, ReturnType<typeof deferred<unknown[]>>>()
    setup((_, params) => {
      const id = (params as { case: number }).case
      pending.set(id, deferred())
      return pending.get(id)!.promise
    })
    const fixture = TestBed.createComponent(PropertiesCard)
    fixture.componentRef.setInput('model', 'TestCase')
    fixture.componentRef.setInput('attr', 'case')
    fixture.componentRef.setInput('objectId', 1)
    await settle(fixture)
    pending.get(1)!.resolve([{ id: 1, name: 'a', value: 'x' }])
    await settle(fixture)
    expect(fixture.componentInstance.rows().length).toBe(1)

    fixture.componentRef.setInput('objectId', 2)
    await settle(fixture)
    expect(fixture.componentInstance.rows()).toEqual([])
    fixture.componentRef.setInput('objectId', 3)
    await settle(fixture)
    pending.get(3)!.resolve([{ id: 3, name: 'c', value: 'z' }])
    await settle(fixture)
    pending.get(2)!.resolve([{ id: 2, name: 'b', value: 'y' }])
    await settle(fixture)
    expect(fixture.componentInstance.rows().map(r => r.id)).toEqual([3])
  })

  it('properties: a failed load of another object shows nothing', async () => {
    let fail = false
    setup(async () => { if (fail) { throw new Error('x') } return [{ id: 1, name: 'a', value: 'x' }] })
    const fixture = TestBed.createComponent(PropertiesCard)
    fixture.componentRef.setInput('model', 'TestCase')
    fixture.componentRef.setInput('attr', 'case')
    fixture.componentRef.setInput('objectId', 1)
    await settle(fixture)
    fail = true
    fixture.componentRef.setInput('objectId', 2)
    await settle(fixture)
    expect(fixture.componentInstance.rows()).toEqual([])
  })

  it('bugs: a stale response is ignored and the links are cleared when the query changes', async () => {
    const pending: ReturnType<typeof deferred<unknown[]>>[] = []
    setup(() => { pending.push(deferred()); return pending[pending.length - 1].promise })
    const fixture = TestBed.createComponent(BugsCard)
    fixture.componentRef.setInput('query', { execution: 1 })
    await settle(fixture)
    pending[0].resolve([{ id: 1, url: 'u1' }])
    await settle(fixture)
    expect(fixture.componentInstance.links().length).toBe(1)
    fixture.componentRef.setInput('query', { execution: 2 })
    await settle(fixture)
    expect(fixture.componentInstance.links()).toEqual([])
    fixture.componentRef.setInput('query', { execution: 3 })
    await settle(fixture)
    pending[2].resolve([{ id: 3, url: 'u3' }])
    await settle(fixture)
    pending[1].resolve([{ id: 2, url: 'u2' }])
    await settle(fixture)
    expect(fixture.componentInstance.links().map(l => l.id)).toEqual([3])
  })

  it('bugs: open, close, open before the response makes one request; a failure can be retried', async () => {
    const pending: ReturnType<typeof deferred<unknown>>[] = []
    const rpc = setup(method => {
      if (method === 'TestExecution.get_links') {
        return Promise.resolve([])
      }
      pending.push(deferred())
      return pending[pending.length - 1].promise
    })
    const fixture = TestBed.createComponent(BugsCard)
    fixture.componentRef.setInput('query', {})
    await settle(fixture)
    const component = fixture.componentInstance
    const calls = () => rpc.mock.calls.filter(([method]) => method === 'Bug.details').length
    const all = [component.toggle('u'), component.toggle('u'), component.toggle('u')]
    expect(calls()).toBe(1)
    pending[0].reject(new Error('down'))
    await Promise.all(all)
    expect(component.open().has('u')).toBe(false)
    expect(component.details().has('u')).toBe(false)

    const retry = component.toggle('u')
    expect(calls()).toBe(2)
    pending[1].resolve({ title: 'T', description: 'D' })
    await retry
    expect(component.open().has('u')).toBe(true)
    expect(component.details().get('u')?.title).toBe('T')
  })

  describe('duration input', () => {
    function render(value: number | null) {
      setup(() => Promise.resolve(null))
      const fixture = TestBed.createComponent(DurationInput)
      fixture.componentRef.setInput('label', 'Estimated time')
      fixture.componentRef.setInput('value', value)
      const emitted: (number | null)[] = []
      fixture.componentInstance.valueChange.subscribe(v => emitted.push(v))
      fixture.detectChanges()
      const inputs = (): HTMLInputElement[] => [...fixture.nativeElement.querySelectorAll('input')]
      const type = (index: number, text: string) => {
        const element = inputs()[index]
        element.value = text
        element.dispatchEvent(new Event('input'))
        fixture.detectChanges()
      }
      const commit = (index: number) => {
        inputs()[index].dispatchEvent(new Event('change'))
        fixture.detectChanges()
      }
      return { fixture, emitted, inputs, type, commit }
    }

    it('shows the value', () => {
      expect(render(93784).inputs().map(i => i.value)).toEqual(['1', '2', '3', '4'])
    })

    it('does not rewrite what is being typed, normalises on change', () => {
      const { fixture, emitted, inputs, type, commit } = render(null)
      type(1, '')
      expect(inputs()[1].value).toBe('')
      expect(emitted.at(-1)).toBeNull()
      commit(1)
      expect(inputs()[1].value).toBe('0')

      type(1, '90')
      fixture.componentRef.setInput('value', emitted.at(-1))
      fixture.detectChanges()
      expect(inputs().map(i => i.value)).toEqual(['0', '90', '0', '0'])
      expect(emitted.at(-1)).toBe(90 * 3600)
      commit(1)
      expect(inputs().map(i => i.value)).toEqual(['3', '18', '0', '0'])

      type(0, '10000')
      expect(inputs()[0].value).toBe('10000')
      commit(0)
      expect(inputs()[0].value).toBe('9999')

      type(3, '1.5')
      expect(inputs()[3].value).toBe('1.5')
      commit(3)
      expect(inputs()[3].value).toBe('0')
    })

    it('takes over a change from outside, also to an earlier value', () => {
      const { fixture, inputs, type } = render(5)
      type(3, '7')
      fixture.componentRef.setInput('value', 7)
      fixture.detectChanges()
      fixture.componentRef.setInput('value', 5)
      fixture.detectChanges()
      expect(inputs()[3].value).toBe('5')
      type(3, '9')
      fixture.componentRef.setInput('value', 9)
      fixture.detectChanges()
      fixture.componentRef.setInput('value', 5)
      fixture.detectChanges()
      expect(inputs()[3].value).toBe('5')
    })
  })
})

describe('Autocomplete', () => {
  function setup(keepText: boolean) {
    TestBed.configureTestingModule({ providers: [{ provide: NotifyService, useValue: { failure: vi.fn() } }] })
    const fixture = TestBed.createComponent(Autocomplete)
    fixture.componentRef.setInput('label', 'Summary')
    fixture.componentRef.setInput('search', () => Promise.resolve([]))
    fixture.componentRef.setInput('keepText', keepText)
    fixture.detectChanges()
    return fixture.componentInstance
  }

  it('shows the name of a picked suggestion', () => {
    const box = setup(false)
    box.onInput('log')
    box.onSelect({ id: 3, name: 'TC-3: login' })
    expect(box.text()).toBe('TC-3: login')
  })

  it('keeps the typed text when it only suggests', () => {
    const box = setup(true)
    box.onInput('log')
    const picked = vi.fn()
    box.picked.subscribe(picked)
    box.onSelect({ id: 3, name: 'TC-3: login' })
    expect(box.text()).toBe('log')
    expect(box.display({ id: 3, name: 'TC-3: login' })).toBe('log')
    expect(picked).toHaveBeenCalledWith({ id: 3, name: 'TC-3: login' })
  })
})

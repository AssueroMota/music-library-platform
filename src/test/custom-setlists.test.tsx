import { act, fireEvent, render, screen, within, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import { MemberRepertoire } from '../components/MemberRepertoire'
import { SetlistCalendarPreview } from '../components/SetlistCalendarPreview'
import { CustomSetlistsPreview } from '../components/CustomSetlistsPreview'
import type { MemberLibraryData } from '../../shared/library'
import type { CustomSetlist } from '../../shared/custom-setlists'
import { isSetlistExpired, setlistToday } from '../../shared/custom-setlists'

vi.mock('../components/ProtectedMedia', () => ({
  ProtectedMedia: ({ asset }: { asset: { title: string } }) => <p>Material: {asset.title}</p>,
}))

const john = { title: 'All of Me', artist: 'John Legend', instrument: 'violin' }
const frank = { title: 'All of Me', artist: 'Frank Sinatra', instrument: 'violin' }
const fix = { title: 'Fix You', artist: 'Coldplay', instrument: 'violin' }
const data: MemberLibraryData = {
  setlistLimit: 10,
  products: [],
  assets: [
    ...[john, frank, fix].map((song, index) => ({
      ...song,
      songTitle: song.title,
      id: `score-${index}`,
      style: 'Pop',
      kind: 'score',
      format: 'pdf',
    })),
    { ...fix, songTitle: fix.title, id: 'audio', style: 'Pop', kind: 'audio', format: 'mp3' },
    {
      ...fix,
      songTitle: 'Vídeo exclusivo',
      id: 'video',
      style: 'Pop',
      kind: 'video',
      format: 'mp4',
    },
  ],
}

afterEach(() => {
  vi.unstubAllGlobals()
  localStorage.clear()
})

function setup(initial: CustomSetlist[] = []) {
  let stored = initial
  const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
    if (init?.method === 'POST' || init?.method === 'PUT') {
      const saved = { id: 'saved-1', ...JSON.parse(init.body as string) } as CustomSetlist
      stored = [saved]
      return new Response(JSON.stringify(saved))
    }
    if (init?.method === 'DELETE') {
      stored = []
      return new Response(JSON.stringify({ deleted: true }))
    }
    return new Response(JSON.stringify({ setlists: stored }))
  })
  vi.stubGlobal('fetch', fetchMock)
  return { user: userEvent.setup(), fetchMock }
}

it('cria com versões distintas, reordena, persiste na conta, reabre e edita sem misturar áudio ou vídeo no básico', async () => {
  const { user, fetchMock } = setup()
  const first = render(<MemberRepertoire data={data} token="member-token" />)
  expect(fetchMock).not.toHaveBeenCalled()
  await user.click(screen.getByRole('button', { name: 'Meus setlists' }))
  expect(await screen.findByText('Seu repertório, do seu jeito.')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Criar setlist' }))
  await user.type(screen.getByRole('textbox', { name: 'Nome do setlist' }), 'Meu casamento')
  expect(screen.getByRole('button', { name: 'Salvar setlist' })).toBeDisabled()
  expect(screen.queryByText('Vídeo exclusivo')).not.toBeInTheDocument()
  expect(screen.getAllByRole('button', { name: /^Adicionar All of Me/ })).toHaveLength(2)
  await user.click(screen.getByRole('button', { name: 'Adicionar All of Me de John Legend' }))
  expect(screen.getByRole('button', { name: 'Adicionar All of Me de John Legend' })).toBeDisabled()
  await user.click(screen.getByRole('button', { name: 'Adicionar All of Me de Frank Sinatra' }))
  const order = screen.getByRole('list', { name: 'Ordem das músicas' })
  const firstSong = within(order).getAllByRole('listitem')[0]
  const grip = firstSong.querySelector('.custom-song-grip')!
  Object.defineProperty(grip, 'setPointerCapture', { value: vi.fn() })
  fireEvent.pointerDown(grip, { pointerId: 1, isPrimary: true, button: 0 })
  expect(firstSong).toHaveAttribute('data-dragging', 'true')
  expect(document.querySelector('.custom-song-drag-card')).toHaveTextContent('John Legend')
  fireEvent.lostPointerCapture(grip, { pointerId: 1 })
  expect(document.querySelector('.custom-song-drag-card')).toBeNull()
  await user.click(screen.getAllByRole('button', { name: 'Mover All of Me para baixo' })[0])
  expect(
    within(order)
      .getAllByRole('listitem')
      .map((item) => item.textContent),
  ).toEqual([expect.stringContaining('Frank Sinatra'), expect.stringContaining('John Legend')])
  await user.click(screen.getByRole('button', { name: 'Salvar setlist' }))
  expect(await screen.findByRole('status')).toHaveTextContent('Setlist salvo na sua conta.')
  const call = fetchMock.mock.calls.find(([, init]) => init?.method === 'POST')!
  expect(call[1]?.headers).toMatchObject({ Authorization: 'Bearer member-token' })
  expect(JSON.parse(call[1]?.body as string)).toMatchObject({
    title: 'Meu casamento',
    songs: [frank, john],
  })
  first.unmount()
  render(<MemberRepertoire data={data} token="renewed-token" />)
  await user.click(screen.getByRole('button', { name: 'Meus setlists' }))
  await user.click(await screen.findByRole('button', { name: 'Abrir meu setlist Meu casamento' }))
  const savedOrder = screen.getByRole('list', { name: 'Músicas do setlist personalizado' })
  await user.click(
    within(savedOrder).getAllByRole('button', { name: 'Abrir materiais de All of Me' })[0],
  )
  expect(screen.getByRole('dialog', { name: 'Materiais de All of Me' })).toHaveTextContent(
    'Material: All of Me',
  )
  await user.click(screen.getByRole('button', { name: 'Fechar materiais' }))
  await user.click(screen.getByRole('button', { name: 'Editar setlist' }))
  await user.clear(screen.getByRole('textbox', { name: 'Nome do setlist' }))
  await user.type(screen.getByRole('textbox', { name: 'Nome do setlist' }), 'Show')
  await user.click(screen.getAllByRole('button', { name: 'Remover All of Me' })[0])
  await user.click(screen.getByRole('button', { name: 'Salvar setlist' }))
  await waitFor(() => expect(screen.getByRole('heading', { name: 'Show' })).toBeInTheDocument())
  expect(
    JSON.parse(
      fetchMock.mock.calls.filter(([, init]) => init?.method === 'PUT').at(-1)![1]?.body as string,
    ),
  ).toMatchObject({ title: 'Show', songs: [john], status: 'ready' })
})

it('mantém o rascunho após falha e permite tentar novamente sem confirmação', async () => {
  const { user, fetchMock } = setup([{ id: 'saved-1', title: 'Original', songs: [fix] }])
  render(<MemberRepertoire data={data} token="member-token" />)
  await user.click(screen.getByRole('button', { name: 'Meus setlists' }))
  await user.click(await screen.findByRole('button', { name: 'Abrir meu setlist Original' }))
  await user.click(screen.getByRole('button', { name: 'Editar setlist' }))
  await user.type(screen.getByRole('textbox', { name: 'Nome do setlist' }), ' editado')
  fetchMock.mockResolvedValueOnce(
    new Response(JSON.stringify({ message: 'Falha ao salvar.' }), { status: 503 }),
  )
  await user.click(screen.getByRole('button', { name: 'Salvar setlist' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Falha ao salvar.')
  expect(screen.getByRole('textbox', { name: 'Nome do setlist' })).toHaveValue('Original editado')
  await user.click(screen.getByRole('button', { name: 'Salvar setlist' }))
  expect(await screen.findByRole('heading', { name: 'Original editado' })).toBeInTheDocument()
})

it('exige confirmação para excluir, preserva o setlist na falha e permite tentar novamente', async () => {
  const { user, fetchMock } = setup([{ id: 'saved-1', title: 'Show', songs: [fix] }])
  render(<MemberRepertoire data={data} token="member-token" />)
  await user.click(screen.getByRole('button', { name: 'Meus setlists' }))
  await user.click(await screen.findByRole('button', { name: 'Abrir meu setlist Show' }))
  await user.click(screen.getByRole('button', { name: 'Excluir setlist' }))
  await user.click(screen.getByRole('button', { name: 'Cancelar' }))
  expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'DELETE')).toBe(false)
  await user.click(screen.getByRole('button', { name: 'Excluir setlist' }))
  fetchMock.mockResolvedValueOnce(
    new Response(JSON.stringify({ message: 'Falha ao excluir.' }), { status: 503 }),
  )
  await user.click(screen.getByRole('button', { name: 'Confirmar exclusão' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Falha ao excluir.')
  expect(screen.getByRole('heading', { name: 'Show' })).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Confirmar exclusão' }))
  expect(await screen.findByText('Setlist excluído.')).toHaveAttribute('role', 'status')
  expect(screen.getByText('Seu repertório, do seu jeito.')).toBeInTheDocument()
})

it('mantém músicas indisponíveis identificadas e exige removê-las antes de salvar', async () => {
  const missing = { title: 'Música removida', artist: 'Artista', instrument: 'cello' }
  const { user } = setup([{ id: 'saved-1', title: 'Antigo', songs: [missing, fix] }])
  render(<MemberRepertoire data={data} token="member-token" />)
  await user.click(screen.getByRole('button', { name: 'Meus setlists' }))
  await user.click(await screen.findByRole('button', { name: 'Abrir meu setlist Antigo' }))
  expect(
    screen.queryByRole('button', { name: 'Abrir materiais de Música removida' }),
  ).not.toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Editar setlist' }))
  expect(screen.getByRole('button', { name: 'Salvar setlist' })).toBeDisabled()
  await user.click(screen.getByRole('button', { name: 'Remover Música removida' }))
  expect(screen.getByRole('button', { name: 'Salvar setlist' })).toBeEnabled()
})

it('mostra falha de carregamento com tentativa nova e não mostra a função na demonstração pública', async () => {
  const { user, fetchMock } = setup()
  fetchMock.mockResolvedValueOnce(
    new Response(JSON.stringify({ message: 'Sem conexão.' }), { status: 503 }),
  )
  const view = render(<MemberRepertoire data={data} token="member-token" />)
  await user.click(screen.getByRole('button', { name: 'Meus setlists' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Sem conexão.')
  expect(screen.getByRole('button', { name: 'Criar setlist' })).toBeDisabled()
  await user.click(screen.getByRole('button', { name: 'Tentar novamente' }))
  expect(await screen.findByText('Seu repertório, do seu jeito.')).toBeInTheDocument()
  view.unmount()
  render(<MemberRepertoire data={data} token="" previewMedia={{}} />)
  expect(screen.queryByRole('button', { name: 'Meus setlists' })).not.toBeInTheDocument()
})

it('salva rascunho incompleto automaticamente e preserva ao voltar sem confirmar', async () => {
  const { user, fetchMock } = setup()
  render(<MemberRepertoire data={data} token="member-token" />)
  await user.click(screen.getByRole('button', { name: 'Meus setlists' }))
  await user.click(await screen.findByRole('button', { name: 'Criar setlist' }))
  await user.type(screen.getByLabelText('Nome do setlist'), 'Em preparação')
  await waitFor(() =>
    expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'POST')).toBe(true),
  )
  const body = JSON.parse(
    fetchMock.mock.calls.find(([, init]) => init?.method === 'POST')![1]?.body as string,
  )
  expect(body).toMatchObject({
    title: 'Em preparação',
    songs: [],
    status: 'draft',
    type: 'personal',
    eventDate: null,
  })
  await user.click(screen.getByRole('button', { name: 'Voltar aos meus setlists' }))
  await user.click(await screen.findByRole('button', { name: 'Abrir meu setlist Em preparação' }))
  expect(screen.getByText(/Setlist próprio · Sem vencimento · Rascunho/)).toBeInTheDocument()
})

it('recupera alterações ao recarregar antes do salvamento automático', async () => {
  const { user } = setup()
  const view = render(<MemberRepertoire data={data} token="member-token" />)
  await user.click(screen.getByRole('button', { name: 'Meus setlists' }))
  await user.click(await screen.findByRole('button', { name: 'Criar setlist' }))
  fireEvent.change(screen.getByLabelText('Nome do setlist'), { target: { value: 'Não perder' } })
  view.unmount()
  render(<MemberRepertoire data={data} token="member-token" />)
  await user.click(screen.getByRole('button', { name: 'Meus setlists' }))
  expect(await screen.findByLabelText('Nome do setlist')).toHaveValue('Não perder')
})

it('não perde edições durante requisição lenta nem cria setlists duplicados', async () => {
  const { user, fetchMock } = setup()
  render(<MemberRepertoire data={data} token="member-token" />)
  await user.click(screen.getByRole('button', { name: 'Meus setlists' }))
  await user.click(await screen.findByRole('button', { name: 'Criar setlist' }))
  let finish!: (response: Response) => void
  fetchMock.mockImplementationOnce(
    () =>
      new Promise<Response>((resolve) => {
        finish = resolve
      }),
  )
  fireEvent.change(screen.getByLabelText('Nome do setlist'), { target: { value: 'Primeiro' } })
  await waitFor(() => expect(finish).toBeDefined())
  const firstBody = JSON.parse(
    fetchMock.mock.calls.find(([, init]) => init?.method === 'POST')![1]?.body as string,
  )
  fireEvent.change(screen.getByLabelText('Nome do setlist'), { target: { value: 'Última edição' } })
  await act(async () => {
    finish(new Response(JSON.stringify(firstBody)))
  })
  await waitFor(() =>
    expect(fetchMock.mock.calls.filter(([, init]) => init?.method === 'PUT')).toHaveLength(1),
  )
  expect(fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST')).toHaveLength(1)
  expect(JSON.parse(fetchMock.mock.calls.at(-1)![1]?.body as string)).toMatchObject({
    id: firstBody.id,
    title: 'Última edição',
  })
})

it('exige data nos eventos, mantém pessoal sem vencimento e permite reativar evento vencido', async () => {
  const { user } = setup([
    {
      id: 'saved-1',
      title: 'Casamento antigo',
      songs: [fix],
      type: 'wedding',
      eventDate: '2000-01-01',
      status: 'ready',
    },
  ])
  render(<MemberRepertoire data={data} token="member-token" />)
  await user.click(screen.getByRole('button', { name: 'Meus setlists' }))
  await screen.findByLabelText('Exibir setlists')
  expect(
    screen.queryByRole('button', { name: 'Abrir meu setlist Casamento antigo' }),
  ).not.toBeInTheDocument()
  await user.selectOptions(screen.getByLabelText('Exibir setlists'), 'expired')
  await user.click(screen.getByRole('button', { name: 'Abrir meu setlist Casamento antigo' }))
  expect(screen.getByText(/Inativo — evento encerrado/)).toBeInTheDocument()
  expect(
    screen.queryByRole('button', { name: 'Abrir materiais de Fix You' }),
  ).not.toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Editar setlist' }))
  fireEvent.change(screen.getByLabelText('Data do evento'), { target: { value: '' } })
  expect(screen.getByRole('button', { name: 'Salvar setlist' })).toBeDisabled()
  fireEvent.change(screen.getByLabelText('Data do evento'), { target: { value: '2099-12-12' } })
  await user.click(screen.getByRole('button', { name: 'Salvar setlist' }))
  expect(
    await screen.findByRole('button', { name: 'Abrir materiais de Fix You' }),
  ).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Editar setlist' }))
  await user.selectOptions(screen.getByLabelText('Tipo do setlist'), 'personal')
  expect(screen.getByLabelText('Data do evento')).toBeDisabled()
  expect(screen.getByLabelText('Data do evento')).toHaveValue('')
})

it('vence apenas depois do dia do evento pelo calendário de São Paulo', () => {
  const event = { type: 'event' as const, eventDate: '2026-12-12' }
  expect(setlistToday(new Date('2026-12-13T02:59:59Z'))).toBe('2026-12-12')
  expect(isSetlistExpired(event, '2026-12-12')).toBe(false)
  expect(isSetlistExpired(event, '2026-12-13')).toBe(true)
  expect(isSetlistExpired({ type: 'personal', eventDate: '2000-01-01' }, '2026-12-13')).toBe(false)
  expect(isSetlistExpired({}, '2026-12-13')).toBe(false)
})

it('combina busca, tipo, situação e período, ordena por data ou nome e limpa os filtros', async () => {
  const { user } = setup([
    { id: 'personal', title: 'Álbum próprio', songs: [fix], type: 'personal', status: 'ready' },
    {
      id: 'far',
      title: 'Casamento Zélia',
      songs: [fix],
      type: 'wedding',
      eventDate: '2099-12-12',
      status: 'ready',
    },
    {
      id: 'near',
      title: 'Restaurante Árvore',
      songs: [fix],
      type: 'restaurant',
      eventDate: '2099-01-01',
      status: 'ready',
    },
    {
      id: 'draft',
      title: 'Casamento Ana',
      songs: [],
      type: 'wedding',
      eventDate: '2099-06-15',
      status: 'draft',
    },
    {
      id: 'old',
      title: 'Evento antigo',
      songs: [fix],
      type: 'event',
      eventDate: '2000-01-01',
      status: 'ready',
    },
  ])
  render(<MemberRepertoire data={data} token="member-token" />)
  await user.click(screen.getByRole('button', { name: 'Meus setlists' }))
  await screen.findByLabelText('Ordenar setlists')
  const titles = () =>
    screen
      .queryAllByRole('button', { name: /^Abrir meu setlist / })
      .map((item) => item.getAttribute('aria-label')!.replace('Abrir meu setlist ', ''))
  expect(titles()).toEqual([
    'Restaurante Árvore',
    'Casamento Ana',
    'Casamento Zélia',
    'Álbum próprio',
  ])
  await user.selectOptions(screen.getByLabelText('Ordenar setlists'), 'date-desc')
  expect(titles()).toEqual([
    'Casamento Zélia',
    'Casamento Ana',
    'Restaurante Árvore',
    'Álbum próprio',
  ])
  await user.selectOptions(screen.getByLabelText('Ordenar setlists'), 'name-asc')
  expect(titles()).toEqual([
    'Álbum próprio',
    'Casamento Ana',
    'Casamento Zélia',
    'Restaurante Árvore',
  ])
  await user.selectOptions(screen.getByLabelText('Ordenar setlists'), 'name-desc')
  expect(titles()).toEqual([
    'Restaurante Árvore',
    'Casamento Zélia',
    'Casamento Ana',
    'Álbum próprio',
  ])
  await user.selectOptions(screen.getByLabelText('Ordenar setlists'), 'recent')
  expect(titles()).toEqual([
    'Álbum próprio',
    'Casamento Zélia',
    'Restaurante Árvore',
    'Casamento Ana',
  ])
  await user.selectOptions(screen.getByLabelText('Filtrar por tipo'), 'wedding')
  expect(titles()).toEqual(['Casamento Zélia', 'Casamento Ana'])
  await user.selectOptions(screen.getByLabelText('Exibir setlists'), 'draft')
  expect(titles()).toEqual(['Casamento Ana'])
  await user.selectOptions(screen.getByLabelText('Exibir setlists'), 'ready')
  expect(titles()).toEqual(['Casamento Zélia'])
  await user.click(screen.getByRole('button', { name: 'Limpar filtros' }))
  await user.type(screen.getByLabelText('Buscar setlists'), 'arvore')
  expect(titles()).toEqual(['Restaurante Árvore'])
  await user.click(screen.getByRole('button', { name: 'Limpar filtros' }))
  fireEvent.change(screen.getByLabelText('Data inicial'), { target: { value: '2099-01-01' } })
  fireEvent.change(screen.getByLabelText('Data final'), { target: { value: '2099-06-15' } })
  expect(titles()).toEqual(['Restaurante Árvore', 'Casamento Ana'])
  expect(screen.getByRole('status')).toHaveTextContent('2 de 5 setlists')
  await user.selectOptions(screen.getByLabelText('Filtrar por tipo'), 'wedding')
  expect(titles()).toEqual(['Casamento Ana'])
  await user.type(screen.getByLabelText('Buscar setlists'), 'Inexistente')
  expect(screen.getByText('Nenhum setlist nesta seleção.')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Limpar filtros' }))
  await user.selectOptions(screen.getByLabelText('Exibir setlists'), 'expired')
  expect(titles()).toEqual(['Evento antigo'])
  await user.selectOptions(screen.getByLabelText('Exibir setlists'), 'all')
  expect(titles()).toHaveLength(5)
})

it('mostra somente tipos e situações cadastrados nos filtros, mantendo todos os tipos na criação', async () => {
  const { user } = setup([
    { id: 'legacy', title: 'Meu repertório', songs: [fix] },
    {
      id: 'wedding',
      title: 'Cerimônia',
      songs: [fix],
      type: 'wedding',
      eventDate: '2099-12-12',
      status: 'ready',
    },
  ])
  render(<MemberRepertoire data={data} token="member-token" />)
  await user.click(screen.getByRole('button', { name: 'Meus setlists' }))
  const types = await screen.findByLabelText('Filtrar por tipo')
  expect(
    within(types)
      .getAllByRole('option')
      .map((option) => option.textContent),
  ).toEqual(['Todos os tipos', 'Setlist próprio', 'Casamento — cerimônia'])
  const statuses = screen.getByLabelText('Exibir setlists')
  expect(within(statuses).queryByRole('option', { name: 'Rascunhos' })).not.toBeInTheDocument()
  expect(within(statuses).queryByRole('option', { name: 'Inativos' })).not.toBeInTheDocument()
  expect(within(statuses).getByRole('option', { name: 'Ativos' })).toBeInTheDocument()
  expect(within(screen.getByLabelText('Ordenar setlists')).getAllByRole('option')).toHaveLength(5)
  await user.selectOptions(types, 'wedding')
  await user.click(screen.getByRole('button', { name: 'Abrir meu setlist Cerimônia' }))
  await user.click(screen.getByRole('button', { name: 'Excluir setlist' }))
  await user.click(screen.getByRole('button', { name: 'Confirmar exclusão' }))
  await screen.findByText('Setlist excluído.')
  expect(screen.getByLabelText('Filtrar por tipo')).toHaveValue('all')
  expect(
    screen.getByRole('button', { name: 'Abrir meu setlist Meu repertório' }),
  ).toBeInTheDocument()
  expect(
    within(screen.getByLabelText('Filtrar por tipo')).queryByRole('option', {
      name: 'Casamento — cerimônia',
    }),
  ).not.toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Criar setlist' }))
  expect(within(screen.getByLabelText('Tipo do setlist')).getAllByRole('option')).toHaveLength(24)
})

it('mostra eventos no calendário mensal e abre o setlist selecionado', async () => {
  const today = setlistToday()
  const { user } = setup([
    { id: 'show', title: 'Show da biblioteca', songs: [fix], type: 'show', eventDate: today },
    { id: 'personal', title: 'Repertório particular', songs: [john], type: 'personal' },
  ])
  render(<MemberRepertoire data={{ ...data, setlistLimit: 42 }} token="member-token" />)
  const nav = screen.getByRole('navigation', { name: 'Explorar biblioteca' })
  expect(
    within(nav)
      .getAllByRole('button')
      .map((button) => button.textContent),
  ).toEqual([
    expect.stringContaining('Partituras + Playbacks'),
    expect.stringContaining('Partituras guiadas'),
    expect.stringContaining('Calendário de setlists'),
    expect.stringContaining('Meus setlists'),
  ])
  await user.click(within(nav).getByRole('button', { name: 'Calendário de setlists' }))
  expect(await screen.findByRole('button', { name: 'Show da biblioteca' })).toBeInTheDocument()
  expect(screen.queryByText('Repertório particular')).not.toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Próximo mês' }))
  expect(screen.queryByRole('button', { name: 'Show da biblioteca' })).not.toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Hoje' }))
  await user.click(screen.getByRole('button', { name: 'Adicionar evento' }))
  const editor = screen.getByRole('dialog', { name: 'Adicionar evento' })
  expect(within(editor).getByLabelText('Data do evento')).toHaveValue(today)
  expect(within(editor).getByLabelText('Tipo de evento')).toHaveValue('event')
  await user.click(within(editor).getByRole('button', { name: 'Fechar formulário do evento' }))
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  await user.click(screen.getByRole('button', { current: 'date' }))
  const day = screen.getByRole('dialog')
  expect(await within(day).findByRole('button', { name: 'Show da biblioteca' })).toBeInTheDocument()
  await user.click(within(day).getByRole('button', { name: 'Adicionar evento' }))
  const dayEditor = screen.getByRole('dialog', { name: 'Adicionar evento' })
  expect(within(dayEditor).getByLabelText('Data do evento')).toHaveValue(today)
  await user.click(within(dayEditor).getByRole('button', { name: 'Fechar formulário do evento' }))
  await user.click(await screen.findByRole('button', { name: 'Show da biblioteca' }))
  expect(await screen.findByRole('heading', { name: 'Show da biblioteca' })).toBeInTheDocument()
})

it('cadastra, edita, monta o setlist e confirma a exclusão pelo calendário', async () => {
  const { user, fetchMock } = setup()
  const today = setlistToday()
  const { container } = render(<MemberRepertoire data={data} token="member-token" />)
  await user.click(screen.getByRole('button', { name: 'Calendário de setlists' }))
  await user.click(screen.getByRole('button', { name: 'Adicionar evento' }))
  const create = within(screen.getByRole('dialog', { name: 'Adicionar evento' }))
  await user.type(create.getByLabelText('Nome do evento'), 'Show de teste')
  await user.click(create.getByRole('button', { name: 'Salvar evento' }))
  await screen.findByRole('button', { name: 'Show de teste' })
  const save = fetchMock.mock.calls.find(([, init]) => init?.method === 'POST')
  expect(JSON.parse(save?.[1]?.body as string)).toMatchObject({ eventDate: today, songs: [] })

  await user.click(screen.getByRole('button', { current: 'date' }))
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Editar' }))
  const edit = within(screen.getByRole('dialog', { name: 'Editar evento' }))
  await user.type(edit.getByLabelText('Nome do evento'), ' atualizado')
  await user.click(edit.getByRole('button', { name: 'Salvar evento' }))
  await screen.findByRole('button', { name: 'Show de teste atualizado' })

  await user.click(screen.getByRole('button', { current: 'date' }))
  await user.click(
    within(screen.getByRole('dialog')).getByRole('button', { name: 'Montar setlist' }),
  )
  const playlist = within(screen.getByRole('dialog', { name: 'Montar setlist' }))
  await user.click(playlist.getByRole('button', { name: 'Adicionar Fix You de Coldplay' }))
  await waitFor(() => {
    expect(
      fetchMock.mock.calls.some(
        ([, init]) =>
          init?.method === 'PUT' &&
          JSON.parse(init.body as string).songs.some(
            (song: { title: string }) => song.title === 'Fix You',
          ),
      ),
    ).toBe(true)
  })
  await user.click(playlist.getByRole('button', { name: 'Concluir' }))
  await screen.findByRole('button', { name: 'Show de teste atualizado' })

  await user.click(screen.getByRole('button', { current: 'date' }))
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Reagendar' }))
  const dateEditor = within(screen.getByRole('dialog', { name: 'Reagendar evento' }))
  const currentDate = new Date(today + 'T00:00:00Z')
  const newDate = new Date(
    Date.UTC(currentDate.getUTCFullYear(), currentDate.getUTCMonth() + 1, 15),
  )
  const next = newDate.toISOString().slice(0, 10)
  const formatDate = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'full', timeZone: 'UTC' })
  const nextDayLabel = formatDate.format(newDate)
  expect(
    dateEditor.getByRole('button', { name: formatDate.format(currentDate), pressed: true }),
  ).toBeInTheDocument()
  expect(dateEditor.queryByLabelText('Data do evento')).not.toBeInTheDocument()
  expect(dateEditor.queryByLabelText('Nome do evento')).not.toBeInTheDocument()
  expect(
    screen
      .getByRole('dialog', { name: 'Reagendar evento' })
      .querySelector('.custom-setlists-heading h2'),
  ).not.toHaveFocus()
  await user.click(dateEditor.getByRole('button', { name: 'Próximo mês' }))
  await user.click(dateEditor.getByRole('button', { name: nextDayLabel }))
  await user.click(dateEditor.getByRole('button', { name: 'Salvar nova data' }))
  await screen.findByRole('button', { name: 'Show de teste atualizado' })
  expect(
    fetchMock.mock.calls
      .filter(([, init]) => init?.method === 'PUT')
      .map(([, init]) => JSON.parse(init?.body as string))
      .at(-1),
  ).toMatchObject({ eventDate: next, songs: [fix], status: 'ready' })
  await user.click(screen.getByRole('button', { name: nextDayLabel, pressed: true }))
  const agenda = within(screen.getByRole('dialog'))
  expect(agenda.getByRole('button', { name: 'Editar setlist' })).toBeInTheDocument()
  await user.click(agenda.getByRole('button', { name: 'Excluir' }))
  expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'DELETE')).toBe(false)
  await user.click(agenda.getByRole('button', { name: 'Confirmar exclusão' }))
  expect(await agenda.findByText('Nenhum evento agendado')).toBeInTheDocument()
  expect(container.querySelector('.setlist-calendar-marker')).toBeNull()
})

it('usa o editor de setlists na prévia do calendário e mantém a ordem sem chamar a API', async () => {
  const { user, fetchMock } = setup()
  render(<SetlistCalendarPreview />)
  await user.click(screen.getByRole('button', { current: 'date' }))
  await user.click(
    within(screen.getByRole('dialog')).getByRole('button', { name: 'Montar setlist' }),
  )
  const editor = within(screen.getByRole('dialog', { name: 'Montar setlist' }))
  expect(editor.getByRole('heading', { name: 'Adicionar músicas' })).toBeInTheDocument()
  const style = editor.getByRole('combobox', { name: 'Estilo' })
  const artist = editor.getByRole('combobox', { name: 'Banda / artista' })
  await user.selectOptions(artist, 'Jason Mraz')
  await user.selectOptions(style, 'Gospel')
  expect(artist).toHaveValue('')
  expect(within(artist).queryByRole('option', { name: 'Jason Mraz (1)' })).not.toBeInTheDocument()
  await user.selectOptions(style, '')
  await user.click(editor.getByRole('button', { name: 'Adicionar 93 Million Miles de Jason Mraz' }))
  await user.click(
    editor.getByRole('button', { name: 'Adicionar A Bênção de Gabriel Guedes e Nívea Soares' }),
  )
  await user.click(editor.getByRole('button', { name: 'Mover A Bênção para cima' }))
  await user.click(editor.getByRole('button', { name: 'Concluir' }))
  await user.click(screen.getByRole('button', { current: 'date' }))
  await user.click(
    within(screen.getByRole('dialog')).getByRole('button', { name: 'Editar setlist' }),
  )
  const order = within(screen.getByRole('dialog')).getByRole('list', { name: 'Ordem das músicas' })
  const [first, second] = within(order).getAllByRole('listitem')
  expect(first).toHaveTextContent('A Bênção')
  expect(second).toHaveTextContent('93 Million Miles')
  expect(fetchMock).not.toHaveBeenCalled()
})

it('abre e salva a edição de um setlist de exemplo sem autenticar', async () => {
  const { user, fetchMock } = setup()
  render(<CustomSetlistsPreview />)
  expect(screen.getByRole('heading', { name: 'Meu repertório' })).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Editar setlist' }))
  expect(screen.getByLabelText('Data do evento')).toBeEnabled()
  expect(screen.getByLabelText('Data do evento')).toHaveValue(setlistToday())
  expect(screen.getByRole('heading', { name: 'Personalizar setlist' })).toBeInTheDocument()
  await user.type(screen.getByLabelText('Nome do setlist'), ' revisado')
  await user.click(screen.getByRole('button', { name: 'Salvar setlist' }))
  expect(screen.getByRole('heading', { name: 'Meu repertório revisado' })).toBeInTheDocument()
  expect(fetchMock).not.toHaveBeenCalled()
})

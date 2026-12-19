export type SetlistPlayback =
  { kind: 'library' } | { kind: 'reference'; path: string } | { kind: 'video'; videoId: string }

export interface SharedSetlist {
  title: string
  scoreOnly?: true
  tracks: {
    id: string
    title: string
    artist: string
    playback: SetlistPlayback | null
    scores?: number
    guided?: boolean
  }[]
}

export interface SharedSetlistMaterials {
  scores: { title: string; format: 'pdf' | 'png'; url: string }[]
  guided: string | null
}

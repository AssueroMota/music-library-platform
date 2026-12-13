export type SongPreview = {
  files: { title: string; format: 'pdf' | 'png' | 'mp4'; url: string }[]
  playback: string | null
}

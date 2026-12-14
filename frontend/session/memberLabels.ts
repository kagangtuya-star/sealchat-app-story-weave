export function memberLabels(ids: string[], names: Map<string,string>) {
  const groups = new Map<string,string[]>()
  for (const id of new Set(ids)) {
    const name = names.get(id) || '未知成员'
    if (!groups.has(name)) groups.set(name,[])
    groups.get(name)!.push(id)
  }
  const labels = new Map<string,string>()
  for (const [name,group] of groups) {
    let size = 4
    while (new Set(group.map(id=>id.slice(-size))).size < group.length) size++
    for (const id of group) labels.set(id,group.length>1 || !names.get(id) ? `${name} · ${id.slice(-size)}` : name)
  }
  return labels
}

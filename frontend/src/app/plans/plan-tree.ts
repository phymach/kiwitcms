import { ChangeDetectionStrategy, Component, computed, input, linkedSignal } from '@angular/core'
import { AppLink } from '../shared/app-link'
import { TPipe } from '../shared/t.pipe'
import { TreeNode } from './plans.models'

/** IDs of all nodes above the given one */
export function ancestors(nodes: TreeNode[], id: number): Set<number> {
  const parents = new Map(nodes.map(node => [node.id, node.parentId]))
  const result = new Set<number>()
  let parent = parents.get(id)
  while (parent !== null && parent !== undefined && !result.has(parent)) {
    result.add(parent)
    parent = parents.get(parent)
  }
  return result
}

/** A node is visible when everything above it is expanded. Nodes must be in depth first order */
export function visibleNodes(nodes: TreeNode[], expanded: Set<number>): TreeNode[] {
  const visible = new Set<number>()
  return nodes.filter(node => {
    const result = node.depth === 0 ||
      (node.parentId !== null && visible.has(node.parentId) && expanded.has(node.parentId))
    if (result) {
      visible.add(node.id)
    }
    return result
  })
}

@Component({
  selector: 'app-plan-tree',
  imports: [AppLink, TPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @for (node of visible(); track node.id) {
      <div class="node" [class.current]="node.id === current()" [style.padding-left.px]="node.depth * 16">
        @if (parents().has(node.id)) {
          <button type="button" (click)="toggle(node.id)" [attr.aria-expanded]="expanded().has(node.id)" [attr.aria-label]="'Show more' | t">
            <span class="material-icons" aria-hidden="true">{{ expanded().has(node.id) ? 'expand_more' : 'chevron_right' }}</span>
          </button>
        } @else {
          <span class="leaf"></span>
        }
        <a [appLink]="'/plan/' + node.id + '/'">TP-{{ node.id }}: {{ node.name }}</a>
      </div>
    }`,
  styles: `
    .node { display: flex; align-items: flex-start; overflow-wrap: anywhere; padding: 2px 0; }
    .current { background: #e4f2e4; font-weight: 600; }
    .leaf { flex: 0 0 24px; }
    button { border: 0; background: none; padding: 0; width: 24px; cursor: pointer; }`
})
export class PlanTree {
  readonly nodes = input.required<TreeNode[]>()
  readonly current = input.required<number>()
  readonly expanded = linkedSignal(() => ancestors(this.nodes(), this.current()))
  readonly parents = computed(() => new Set(this.nodes().map(node => node.parentId)))
  readonly visible = computed(() => visibleNodes(this.nodes(), this.expanded()))

  toggle(id: number): void {
    const expanded = new Set(this.expanded())
    if (!expanded.delete(id)) {
      expanded.add(id)
    }
    this.expanded.set(expanded)
  }
}

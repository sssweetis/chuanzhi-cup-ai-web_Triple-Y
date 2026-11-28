// @ts-nocheck -- 国赛演示入口使用原生 JS 组装工作台。
import './styles.css'
import './workbench.css'
import { renderWorkbench } from './components/Workbench.js'
import { initModalA11y } from './util.js'

function boot() {
  initModalA11y()
  const app = document.getElementById('app')
  app.innerHTML = `
    <div id="splash" class="splash" role="presentation">
      <div class="splash-mark">不漏办</div>
      <p>正在打开今天的下一步</p>
    </div>
    <div id="workbenchRoot"></div>`
  renderWorkbench(document.getElementById('workbenchRoot'))

  const splash = document.getElementById('splash')
  const splashSeen = sessionStorage.getItem('triple-y-splash-seen') === '1'
  const dismissSplash = () => {
    if (!splash || splash.classList.contains('is-leaving')) return
    splash.classList.add('is-leaving')
    sessionStorage.setItem('triple-y-splash-seen', '1')
    window.setTimeout(() => splash.remove(), 150)
  }
  if (splashSeen) {
    splash.remove()
  } else {
    splash.addEventListener('click', dismissSplash)
    window.setTimeout(dismissSplash, 420)
  }
}

boot()

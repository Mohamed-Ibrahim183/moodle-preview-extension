/* Classic script for MV3 sandbox page — no ES modules, no chrome.* APIs. */
;(function () {
  'use strict'

  var CHANNEL = 'msp-sb3-player'
  var statusEl = document.getElementById('status')
  var stageEl = document.getElementById('stage')
  var scaffolding = null
  var loadToken = 0
  var parentSource = null

  function setStatus(text, tone) {
    statusEl.textContent = text
    statusEl.dataset.tone = tone === 'bad' ? 'bad' : ''
  }

  function reply(message) {
    var target = parentSource || window.parent
    if (!target || target === window) return
    target.postMessage(message, '*')
  }

  function errorText(error) {
    if (error && error.message) return String(error.message)
    if (typeof error === 'string' && error.trim()) return error
    return 'Failed to run Scratch project.'
  }

  function ensureScaffolding() {
    if (scaffolding) return scaffolding
    if (!window.Scaffolding || !window.Scaffolding.Scaffolding) {
      throw new Error('Scratch runtime failed to load.')
    }
    var instance = new window.Scaffolding.Scaffolding()
    instance.width = 480
    instance.height = 360
    instance.resizeMode = 'preserve-ratio'
    instance.editableLists = false
    instance.shouldConnectPeripherals = true
    instance.usePackagedRuntime = false
    instance.setup()
    stageEl.replaceChildren()
    instance.appendTo(stageEl)
    scaffolding = instance
    return instance
  }

  function loadProject(buffer) {
    var token = ++loadToken
    setStatus('Loading project…')
    var instance = ensureScaffolding()
    instance.stopAll()
    return instance.loadProject(buffer).then(function () {
      if (token !== loadToken) return
      instance.greenFlag()
      setStatus('Running · click the stage for keyboard input')
      reply({ channel: CHANNEL, type: 'LOADED' })
    })
  }

  function disposePlayer() {
    loadToken += 1
    if (scaffolding) {
      try {
        scaffolding.stopAll()
      } catch (_) {
        /* ignore */
      }
    }
    scaffolding = null
    stageEl.replaceChildren()
    setStatus('Stopped')
  }

  function handleHostMessage(message) {
    if (!message || message.channel !== CHANNEL) return Promise.resolve()
    if (message.type === 'LOAD_PROJECT') {
      return loadProject(message.buffer).catch(function (error) {
        var text = errorText(error)
        setStatus(text, 'bad')
        reply({ channel: CHANNEL, type: 'ERROR', message: text })
      })
    }
    if (message.type === 'GREEN_FLAG') {
      try {
        ensureScaffolding().greenFlag()
        setStatus('Running · click the stage for keyboard input')
      } catch (error) {
        reply({ channel: CHANNEL, type: 'ERROR', message: errorText(error) })
      }
      return Promise.resolve()
    }
    if (message.type === 'STOP') {
      try {
        if (scaffolding) scaffolding.stopAll()
        setStatus('Stopped')
      } catch (error) {
        reply({ channel: CHANNEL, type: 'ERROR', message: errorText(error) })
      }
      return Promise.resolve()
    }
    if (message.type === 'DISPOSE') {
      disposePlayer()
      return Promise.resolve()
    }
    return Promise.resolve()
  }

  window.addEventListener('message', function (event) {
    var data = event.data
    if (!data || data.channel !== CHANNEL || typeof data.type !== 'string') return
    if (data.type === 'READY' || data.type === 'LOADED' || data.type === 'ERROR') return
    parentSource = event.source
    handleHostMessage(data)
  })

  try {
    ensureScaffolding()
    setStatus('Ready')
    reply({ channel: CHANNEL, type: 'READY' })
  } catch (error) {
    setStatus(errorText(error), 'bad')
  }
})()

#!/usr/bin/env node

/**
 * Quick Test Script for Text-Only Optimization
 * Run: node test-text-only.js
 */

console.log('🧪 Testing Text-Only Optimization...\n')

// Test 1: Check if translateSpeechTextOnly exists
console.log('✓ Test 1: Checking server function exists...')
try {
  const { translateSpeechTextOnly } = require('./server/utils/speechTranslator')
  if (translateSpeechTextOnly) {
    console.log('  ✅ translateSpeechTextOnly function found')
  } else {
    console.log('  ❌ translateSpeechTextOnly function not found')
  }
} catch (error) {
  console.log('  ❌ Error loading module:', error.message)
}

// Test 2: Check client-side Web Speech API support
console.log('\n✓ Test 2: Checking Web Speech API support...')
console.log('  Note: This test should be run in a browser console')
console.log('  Run in browser: console.log("speechSynthesis" in window)')
console.log('  Expected: true')

// Test 3: Verify socket event handlers
console.log('\n✓ Test 3: Checking socket event handlers...')
const fs = require('fs')
const audioHandlerPath = './server/socket/audioHandler.js'
const useAudioProcessingPath = './client/src/hooks/useAudioProcessing.js'

try {
  const audioHandler = fs.readFileSync(audioHandlerPath, 'utf8')

  if (audioHandler.includes('translateSpeechTextOnly')) {
    console.log('  ✅ Server uses translateSpeechTextOnly')
  } else {
    console.log('  ❌ Server not using translateSpeechTextOnly')
  }

  if (audioHandler.includes("emit('translatedText'")) {
    console.log('  ✅ Server emits translatedText event')
  } else {
    console.log('  ❌ Server not emitting translatedText event')
  }

  const clientHook = fs.readFileSync(useAudioProcessingPath, 'utf8')

  if (clientHook.includes("on('translatedText'")) {
    console.log('  ✅ Client listens for translatedText event')
  } else {
    console.log('  ❌ Client not listening for translatedText event')
  }

  if (clientHook.includes('window.speechSynthesis')) {
    console.log('  ✅ Client uses Web Speech API')
  } else {
    console.log('  ❌ Client not using Web Speech API')
  }
} catch (error) {
  console.log('  ❌ Error reading files:', error.message)
}

// Test 4: Check for optimization markers
console.log('\n✓ Test 4: Checking optimization markers...')
try {
  const audioHandler = fs.readFileSync(audioHandlerPath, 'utf8')

  const markers = [
    { name: '[TEXT-ONLY]', found: audioHandler.includes('[TEXT-ONLY]') },
    { name: '[TTS]', found: audioHandler.includes('[TTS]') || false },
    {
      name: 'mode: text-only',
      found: audioHandler.includes("mode: 'text-only'")
    }
  ]

  markers.forEach(marker => {
    if (marker.found) {
      console.log(`  ✅ ${marker.name} marker found`)
    } else {
      console.log(`  ⚠️  ${marker.name} marker not found`)
    }
  })
} catch (error) {
  console.log('  ❌ Error checking markers:', error.message)
}

// Summary
console.log('\n' + '='.repeat(50))
console.log('📊 Test Summary')
console.log('='.repeat(50))
console.log('\nText-Only Optimization Status:')
console.log('  • Server-side function: Check Test 1')
console.log('  • Socket events: Check Test 3')
console.log('  • Logging markers: Check Test 4')
console.log('\nTo test in production:')
console.log('  1. Start server: cd server && npm run dev')
console.log('  2. Start client: cd client && npm run dev')
console.log('  3. Open browser console and look for:')
console.log('     - [TEXT-ONLY] messages on server')
console.log('     - 🎯 [TEXT-ONLY] messages on client')
console.log('     - [TTS] Speech synthesis messages')
console.log('  4. Make a test call and verify audio plays')
console.log('  5. Check DevTools Network tab:')
console.log('     - translatedText event should be ~500 bytes')
console.log('     - No translatedAudio event (or much smaller)')
console.log('\n✅ Tests complete!\n')

#!/usr/bin/env python3
"""
PokerAI Setup Script
Helps users configure the application for first-time use
"""

import os
import json
import sys
from datetime import datetime

def check_python_version():
    """Check if Python version is compatible"""
    if sys.version_info < (3, 8):
        print("❌ Python 3.8 or higher is required")
        print(f"Current version: {sys.version}")
        return False
    print(f"✅ Python version: {sys.version.split()[0]}")
    return True

def check_dependencies():
    """Check if required dependencies are installed"""
    print("\n📦 Checking dependencies...")
    
    required_packages = [
        'opencv-python',
        'pillow', 
        'numpy',
        'mss',
        'matplotlib',
        'openai'
    ]
    
    missing_packages = []
    
    for package in required_packages:
        try:
            if package == 'opencv-python':
                import cv2
                print(f"✅ {package}")
            elif package == 'pillow':
                from PIL import Image
                print(f"✅ {package}")
            elif package == 'numpy':
                import numpy
                print(f"✅ {package}")
            elif package == 'mss':
                import mss
                print(f"✅ {package}")
            elif package == 'matplotlib':
                import matplotlib
                print(f"✅ {package}")
            elif package == 'openai':
                import openai
                print(f"✅ {package}")
        except ImportError:
            print(f"❌ {package}")
            missing_packages.append(package)
    
    if missing_packages:
        print(f"\n⚠️  Missing packages: {', '.join(missing_packages)}")
        print("Run: pip install -r requirements.txt")
        return False
    
    return True

def setup_settings():
    """Setup settings.json from template"""
    print("\n⚙️  Setting up configuration...")
    
    if os.path.exists('settings.json'):
        print("✅ settings.json already exists")
        return True
    
    if not os.path.exists('settings_template.json'):
        print("❌ settings_template.json not found")
        return False
    
    try:
        # Copy template to settings.json
        with open('settings_template.json', 'r') as f:
            template = json.load(f)
        
        with open('settings.json', 'w') as f:
            json.dump(template, f, indent=4)
        
        print("✅ Created settings.json from template")
        print("⚠️  Remember to add your OpenAI API key to settings.json")
        return True
    
    except Exception as e:
        print(f"❌ Failed to create settings.json: {e}")
        return False

def create_directories():
    """Create necessary directories"""
    print("\n📁 Creating directories...")
    
    directories = ['screenshots']
    
    for directory in directories:
        if not os.path.exists(directory):
            try:
                os.makedirs(directory)
                print(f"✅ Created {directory}/ directory")
            except Exception as e:
                print(f"❌ Failed to create {directory}/: {e}")
                return False
        else:
            print(f"✅ {directory}/ directory exists")
    
    return True

def check_api_key():
    """Check if API key is configured"""
    print("\n🔑 Checking API key configuration...")
    
    try:
        with open('settings.json', 'r') as f:
            settings = json.load(f)
        
        api_key = settings.get('api_key', '')
        
        if api_key == 'your-openai-api-key-here' or not api_key:
            print("⚠️  API key not configured")
            print("Please edit settings.json and add your OpenAI API key")
            return False
        elif api_key.startswith('sk-'):
            print("✅ API key appears to be configured")
            return True
        else:
            print("⚠️  API key format looks incorrect")
            print("OpenAI API keys should start with 'sk-'")
            return False
    
    except Exception as e:
        print(f"❌ Error checking API key: {e}")
        return False

def main():
    """Run setup process"""
    print("🃏 PokerAI Setup")
    print("=" * 40)
    print(f"Setup started at: {datetime.now()}")
    print("=" * 40)
    
    setup_steps = [
        ("Python Version", check_python_version),
        ("Dependencies", check_dependencies),
        ("Settings File", setup_settings),
        ("Directories", create_directories),
        ("API Key", check_api_key)
    ]
    
    passed_steps = 0
    total_steps = len(setup_steps)
    
    for step_name, step_function in setup_steps:
        print(f"\n🔄 {step_name}...")
        if step_function():
            passed_steps += 1
        else:
            print(f"❌ {step_name} failed")
    
    print("\n" + "=" * 40)
    print(f"Setup completed: {passed_steps}/{total_steps} steps")
    
    if passed_steps == total_steps:
        print("🎉 Setup completed successfully!")
        print("\nNext steps:")
        print("1. Run: python poker_bot_gui.py")
        print("2. Configure your capture coordinates")
        print("3. Start analyzing poker games!")
    else:
        print("⚠️  Setup incomplete. Please resolve the issues above.")
        
        if passed_steps >= 3:  # Basic setup done
            print("\nYou can still try running the application:")
            print("python poker_bot_gui.py")

if __name__ == "__main__":
    main() 
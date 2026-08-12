# 🃏 PokerAI - Real-Time Poker Analysis Tool

Made by @YuhgoSlavia on X
Join discord.gg/freeware

- 💬 **FreeWare Discord**: [Freeware](https://discord.gg/freeware)


> **A sophisticated, free poker analysis tool that provides real-time strategic recommendations using advanced GPT-4 Vision AI and computer vision technology.**

![PokerAI Demo](https://via.placeholder.com/800x400/1a1a1a/ffffff?text=PokerAI+Screenshot+Demo)

## ✨ Features

🎯 **AI-Powered Analysis** - Advanced GPT-4 Vision for intelligent game state recognition  
📸 **Smart Screenshot Capture** - Automated region detection and capture  
🧠 **Strategic Recommendations** - Professional poker strategy suggestions  
⌨️ **Hotkey Integration** - Seamless gameplay with customizable shortcuts  
🖥️ **Multi-Monitor Support** - Optimized for dual monitor poker setups  
🎨 **Modern GUI** - Clean, intuitive interface with real-time updates  

## 🚀 Quick Start

### 📋 System Requirements

- **OS**: Windows 10/11
- **Python**: 3.8 or higher
- **RAM**: 4GB minimum, 8GB recommended
- **Display**: Dual monitor setup recommended
- **Internet**: Required for GPT-4 Vision API calls

### ⚡ Installation

1. **Download the latest release**
   ```bash
   git clone https://github.com/yourusername/pokerai.git
   cd pokerai
   ```

2. **Get OpenAI API Key**
   - Sign up at [OpenAI Platform](https://platform.openai.com/)
   - Create an API key with GPT-4 Vision access
   - Add billing information (pay-per-use pricing)

3. **Run the setup script (recommended)**
   ```bash
   python setup.py
   ```
   This will:
   - Check Python version and dependencies
   - Create `settings.json` from template
   - Create necessary directories
   - Verify your configuration

4. **Manual setup (alternative)**
   ```bash
   # Install dependencies
   pip install -r requirements.txt
   
   # Copy the template settings file
   copy settings_template.json settings.json
   
   # Edit settings.json and replace "your-openai-api-key-here" with your actual API key
   # Also update "your-username-here" with your preferred username
   ```

5. **Launch PokerAI**
   ```bash
   python poker_bot_gui.py
   ```

## 🎮 How to Use

### Basic Workflow

1. **🎯 Setup**: Position your poker game on the second monitor
2. **🔑 Configure**: Ensure your OpenAI API key is set in `settings.json`
3. **▶️ Start**: Launch PokerAI and click "Start Listening"
4. **⌨️ Analyze**: Press spacebar (or your custom hotkey) during gameplay
5. **📊 Review**: Get instant AI-powered strategic recommendations

### 🔧 Configuration

| Setting | Default | Description |
|---------|---------|-------------|
| Hotkey | `Space` | Trigger key for analysis |
| Capture Region | Second Monitor | Screenshot area |
| Risk Level | Balanced | Strategy recommendation style |
| API Key | Required | OpenAI API key for GPT-4 Vision |

## 📁 Project Structure

```
pokerai/
├── 🎮 poker_bot_gui.py          # Main application
├── 🧠 gpt_vision_analyzer.py    # GPT-4 Vision analysis engine
├── 📸 screenshot_capture.py     # Capture system
├── 🛠️ setup.py                 # Setup and configuration script
├── ⚙️ settings.json            # Configuration file (create from template)
├── 📋 settings_template.json   # Template for settings
├── 📦 requirements.txt          # Dependencies
├── 📖 README.md                # Documentation
├── 📄 LICENSE                  # MIT License
├── 🚫 .gitignore               # Git ignore rules
└── 📁 screenshots/             # Output folder
```

## 🛠️ Advanced Configuration

### Custom Capture Areas

Edit capture coordinates in `settings.json`:

```json
{
  "coordinates": {
    "full_table": {
      "left": -1467, "top": 144,
      "right": -126, "bottom": 974
    }
  }
}
```

### Risk Level Tuning

Modify risk levels in the GUI or `settings.json`:
- **Conservative**: Safe, tight play recommendations
- **Balanced**: Standard poker strategy (default)
- **Aggressive**: Higher risk, higher reward suggestions

### API Cost Management

- Monitor usage in the GUI's cost tracker
- Optimize image quality vs. speed in `gpt_vision_analyzer.py`
- Set analysis timeout limits in settings

## 🐛 Troubleshooting

<details>
<summary><strong>🔍 Common Issues & Solutions</strong></summary>

### API Key Problems
- ✅ Verify API key is valid and has GPT-4 Vision access
- ✅ Check OpenAI account has sufficient credits
- ✅ Ensure API key is properly formatted in `settings.json`
- ✅ Make sure you copied `settings_template.json` to `settings.json`

### Screenshot Problems
- ✅ Verify second monitor is connected and active
- ✅ Check poker game is visible and unobstructed
- ✅ Adjust capture coordinates in settings

### Analysis Issues
- ✅ Check internet connection for API calls
- ✅ Verify image quality and lighting
- ✅ Ensure poker table is fully visible

### Hotkey Not Working
- ✅ Run application as administrator
- ✅ Check for conflicting hotkey assignments
- ✅ Try alternative hotkey combinations

</details>

## 🎯 Performance Tips

- 🚀 Close unnecessary background applications
- 💡 Ensure consistent lighting conditions
- 🎮 Use supported poker clients for best results
- 🖥️ Keep poker table fully visible and unobstructed
- 💰 Monitor API costs to manage usage

## ⚖️ Legal & Ethical Use

> **Important**: This software is provided as **freeware for educational purposes only**.

- ✅ Personal learning and skill development
- ✅ Offline practice and training
- ❌ Violation of poker site terms of service
- ❌ Unfair advantage in real money games

**Users are solely responsible for compliance with applicable laws and platform terms.**

## 💰 API Costs

PokerAI uses OpenAI's GPT-4 Vision API with pay-per-use pricing:
- **Typical cost**: $0.01-0.03 per analysis
- **Built-in tracker**: Monitor session costs in real-time
- **Optimization**: Images are automatically optimized for speed and cost

## 🤝 Contributing

We welcome contributions! Here's how you can help:

- 🐛 Report bugs and issues
- 💡 Suggest new features
- 🔧 Submit pull requests
- 📖 Improve documentation

## 📄 License

This project is licensed under the MIT License - see the [LICENSE](LICENSE) file for details.

## 🙏 Acknowledgments

- **OpenAI GPT-4 Vision** - Advanced image analysis and strategic recommendations
- **MSS** - Fast screenshot capture
- **OpenCV** - Computer vision processing
- **Tkinter** - GUI framework
- **Pillow** - Image processing

## 📞 Support


- 💬 **FreeWare Discord**: [Freeware](https://discord.gg/freeware)


---

<div align="center">

**⭐ Star this repository if you find it helpful!**

Made with ❤️ for the poker community

</div> 
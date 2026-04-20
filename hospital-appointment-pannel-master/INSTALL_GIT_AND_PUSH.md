# 🔧 Install Git and Push to GitHub

## Step 1: Install Git for Windows

### Option A: Download and Install (Recommended)

1. **Download Git**:
   - Go to: https://git-scm.com/download/win
   - Click "Click here to download" (64-bit version)
   - Save the installer file

2. **Run the Installer**:
   - Double-click the downloaded `.exe` file
   - Click "Next" through the installation wizard
   - **IMPORTANT**: On "Adjusting your PATH environment" screen, select:
     - ✅ "Git from the command line and also from 3rd-party software" (recommended)
   - Keep all other default settings
   - Click "Install"
   - Click "Finish"

3. **Restart Your Terminal**:
   - Close all PowerShell/Command Prompt windows
   - Open a NEW terminal window
   - Test: Type `git --version` (should show version number)

### Option B: Use Git Bash (Comes with Git)

After installing Git, you can use "Git Bash" instead of PowerShell:
- Search for "Git Bash" in Windows Start Menu
- Open it and navigate to your project folder

---

## Step 2: Configure Git (First Time Only)

Open a NEW terminal and run these commands:

```bash
git config --global user.name "Your Name"
git config --global user.email "your.email@example.com"
```

Replace with your actual name and email (use the email associated with your GitHub account).

---

## Step 3: Navigate to Your Project

```bash
cd C:\Users\k\Downloads\hospital-appointment-pannel-main\hospital-appointment-pannel-main
```

---

## Step 4: Initialize Git Repository

```bash
# Initialize git repository
git init

# Add all files
git add .

# Create first commit
git commit -m "Initial commit: Hospital Appointment Queue Management System"
```

---

## Step 5: Connect to Your GitHub Repository

```bash
# Add your GitHub repository as remote
git remote add origin https://github.com/saherkhanhhhh-jpg/smart-appointment-.git

# Verify remote was added
git remote -v
```

---

## Step 6: Push to GitHub

### If Repository is Empty:

```bash
git branch -M main
git push -u origin main
```

### If Repository Already Has Files:

```bash
git branch -M main
git pull origin main --allow-unrelated-histories
git push -u origin main
```

You'll be prompted for your GitHub credentials:
- **Username**: Your GitHub username
- **Password**: Use a Personal Access Token (not your password)

---

## 🔑 Creating a GitHub Personal Access Token

GitHub no longer accepts passwords for Git operations. You need a token:

1. Go to: https://github.com/settings/tokens
2. Click "Generate new token" → "Generate new token (classic)"
3. Give it a name: "Git Push Token"
4. Select scopes:
   - ✅ `repo` (Full control of private repositories)
5. Click "Generate token"
6. **COPY THE TOKEN** (you won't see it again!)
7. Use this token as your password when pushing

---

## 📋 Complete Command Sequence

After installing Git and restarting terminal:

```bash
# Configure Git (first time only)
git config --global user.name "Your Name"
git config --global user.email "your.email@example.com"

# Navigate to project
cd C:\Users\k\Downloads\hospital-appointment-pannel-main\hospital-appointment-pannel-main

# Initialize and commit
git init
git add .
git commit -m "Initial commit: Hospital Appointment Queue Management System"

# Connect to GitHub
git remote add origin https://github.com/saherkhanhhhh-jpg/smart-appointment-.git

# Push to GitHub
git branch -M main
git push -u origin main
```

---

## ❓ Troubleshooting

### Problem: "git: command not found"
**Solution**: 
- Restart your terminal after installing Git
- Or use "Git Bash" instead of PowerShell

### Problem: "Authentication failed"
**Solution**: 
- Use a Personal Access Token instead of password
- See "Creating a GitHub Personal Access Token" section above

### Problem: "Repository already exists"
**Solution**:
```bash
git pull origin main --allow-unrelated-histories
git push -u origin main
```

### Problem: "Permission denied"
**Solution**: 
- Make sure you're logged into the correct GitHub account
- Verify you have write access to the repository

---

## ✅ Verify Upload

After pushing, go to:
```
https://github.com/saherkhanhhhh-jpg/smart-appointment-
```

You should see all your files there!

---

## 🎯 Future Updates

After the initial push, to update your repository:

```bash
# Make changes to your files, then:
git add .
git commit -m "Description of changes"
git push
```

---

**Good luck! 🚀**


import { Readable } from "node:stream";
import UserModel from "../models/user.model.js";
import { sendEmailToUser } from "../services/nodemailer.service.js";
import { checkInputValidation } from "../utils/validation.js";
import jwt from "jsonwebtoken";
import { generateEmailVerificationToken } from "../utils/generateToken.js"; 
import crypto from "node:crypto";
import path from "node:path";
import LoginAttemptModel from "../models/login.model.js";
import { allowedDomains, generateDate, socialPlatforms } from "../utils/constants.js";
import cloudinary from "../services/cloudinary.service.js";
import GroupModel from "../models/group.model.js";
import MessageModel from "../models/message.model.js";
import GroupMessageModel from "../models/group.message.model.js";
import ConversationModel from "../models/conversation.model.js";

const userRegistration = async(req, res)=>{

    try {
        let {name, username, password, email} = req.body;

        // check for email std format, username min chars, password min chars using express-validator

        let errMessage = checkInputValidation(name, username, password, email); // better to send like this because if you send the whole req.body it treats as arry of obj

        if(errMessage){
            return res.status(400).json({
                message : errMessage,
                success : false
            })
        }

        if (password.length <=5){
            return res.status(400).json({
                message : "Password should be min 6 chars",
                success : false
            })
        }

        if(!allowedDomains.some(domain => email.endsWith(domain))){
            return res.status(400).json({
                message : "Please enter a valid Gmail, Hotmail, or Yahoo email address",
                success : false
            });
        }

        // let user = await UserModel.findOne({$or : [{username,email}]});
        let user = await UserModel.findOne({email});

        // checking if exsiting user is verified
        if(user && user.isEmailVerified){
            return res.status(409).json({
                message : `User with the email ${user.email} or username ${user.username} already exist. Please Login!`,
                success : false
            })
        }

        if(user && !user.isEmailVerified && user.username == username){
            return res.status(400).json({
                message : "Username already taken. Try another",
                success : false
            })
        }

        let {unhashedToken, hashedToken, tokenExpiry} = generateEmailVerificationToken();

        if (user && !user.isEmailVerified){
            await UserModel.updateOne(
                {email : email},
                {$set : {
                    username : username,
                    password: password,
                    emailVerificationToken: hashedToken,
                    emailVerificationExpiry: tokenExpiry
                }}
            )
        }else {
            let createUser = await UserModel.create({
                name,
                username,
                password,
                email,
                emailVerificationToken: hashedToken,
                emailVerificationExpiry: tokenExpiry
            });
        }

        let verificationURL = `${req.protocol}://${req.get("host")}/api/v1/auth/verify-email/${unhashedToken}`;

        // console.log("EMAIL USER:", process.env.EMAIL_USER);

        try {
            let emailResult = await sendEmailToUser(email,name, verificationURL);
            console.log("----- waiting for message id ", emailResult.messageId);
        } catch (emailError) {
            console.log("some error in email ", emailError);
        }
       
        res.status(201).json({
            message : "User Verification Email sent Successfully. Please check your email",
            success : true
        });

    } catch (error) {
        res.status(500).json({ 
            message: "Server Error", 
            error: error.message, 
            success: false 
        });
    }
}

const verifyEmailToken = async(req, res)=>{
    try {
        let emailToken = req.params.verificationToken;
        // http://192.168.1.10:7500/api/v1/users/verify-email/abc123

        if (!emailToken) {
            return res.status(400).json({
                message: "Verification token is required",
                success: false
            });
        }

        let hashedToken = crypto.createHash("sha256").update(emailToken).digest("hex");
        // let {tokenExpiry} = generateEmailVerificationToken();  not using now

        let user = await UserModel.findOneAndUpdate(
            {
                emailVerificationToken : hashedToken,
                emailVerificationExpiry : {$gt : Date.now()}
            }, 
            {
                $set : {
                    isEmailVerified: true
                },
                $unset : {
                    emailVerificationToken :"",
                    emailVerificationExpiry:"",
                }
            },
            {
                returnDocument: "after"
            }
        );

        if(!user)
        {
            return res.sendFile(
                path.join(process.cwd(),"public","email-invalid.html")
            )
        }
        
        // return res.redirect(`${req.protocol}://${req.get("host")}/api/v1/users/email-verification-success`);
        res.sendFile(
            path.join(process.cwd(), "public", "email-success.html")
        );

    } catch (error) {
        res.status(500).json({ 
            message: "Server Error", 
            error: error.message, 
            success: false 
        });
    }
}

const userLogin = async(req, res)=>{
    
    try {
        let {email, password} = req.body;

        console.time("login");

        let loginAttempt = await LoginAttemptModel.findOne({email});

        if (loginAttempt && loginAttempt.lockedUntil && loginAttempt.lockedUntil > Date.now()) 
        {
            let remainingMinutes = Math.ceil((loginAttempt.lockedUntil - Date.now()) / 60000);
            return res.status(429).json({
                message: `Too many attempts. Try again after ${remainingMinutes} minutes`,
                success: false
            });
        }

        let user = await UserModel.findOne({email, isEmailVerified: true});

        if(!user){
            return res.status(404).json({
                message : "Invalid User or User not verified",
                success: false
            });
        }

        // checking for password
        let isPasswordCorrect = await user.isPasswordCorrect(password);

        if(!isPasswordCorrect){

            let attempts = await LoginAttemptModel.findOne({email});

            if(!attempts){
                await LoginAttemptModel.create({
                    email,
                    failedAttempts:1,
                    lastAttemptAt : Date.now()
                });
            }else {
                attempts.failedAttempts +=1;
                attempts.lastAttemptAt = Date.now();

                if(attempts.failedAttempts >= 4){
                    attempts.lockedUntil = Date.now() +(15 * 60 *1000) // 15 mins
                    attempts.failedAttempts = 0;
                    attempts.isAccountLocked = true
                }
                await attempts.save();
            }
            return res.status(400).json({
                message : "Invalid Credentials",
                success : false
            })
        }

        if(isPasswordCorrect)
        {
            // await LoginAttemptModel.deleteOne({ email });
           if(loginAttempt !==null){
                loginAttempt.failedAttempts =0;
                loginAttempt.lockedUntil = null;
                loginAttempt.isAccountLocked = false;
                await loginAttempt.save();
           }
        }

        let payload = {
            id : user._id,
            email : user.email
        };

        // for mins : 15m , for hour :1h , for days : 1d
        let accessToken = jwt.sign(payload,process.env.JWT_SECRET_KEY, {expiresIn:"7h"}); 
        let refreshToken = jwt.sign(payload,process.env.JWT_REFRESH_SECRET_KEY, {expiresIn:"1d"});

        user.refreshToken = refreshToken;
        user.status = "online";

        user.previousLogin = user.lastLogin;
        // user.lastLogin = generateDate()
        user.lastLogin = new Date();

        await user.save();

        let data = {
            id: user._id,
            email : user.email,
            name : user.name
        }

    //    console.log(res.getHeaders());

        let cookieOptions = {
            sameSite : "strict",
            secure: false,
            httpOnly: true, 
            // maxAge: 2 * 60 * 60 * 1000,
        };
    
        res.cookie("token", accessToken,cookieOptions)
        .cookie("refreshToken",refreshToken, cookieOptions) 
        .status(200).json({
            message : `Login Success`,
            success : true,
            token : accessToken,
            data : data
        });

        console.timeEnd("login");

    } catch (error) {
        return res.status(500).json({ 
            message: "Server Error", 
            error: error.message, 
            success: false 
        });
    }
}

const userLogout = async(req, res)=>{
    try {
        let id = req.user.id;

        let user = await UserModel.findByIdAndUpdate(
            id,
            { $set: { refreshToken: "" , status : "offline"} },
            {returnDocument: "after"}
        );

        if (!user) {
            return res.status(404).json({
                success: false,
                message: "User does not exist"
            });
        }

        let options = {
            sameSite: "strict",
            secure: false,
            httpOnly: true,
        };

        res.status(200)
        .clearCookie("token",options)
        .clearCookie("refreshToken", options)
        .json({
            message : `Logout Success ${user.name}`,
            success : true
        });

    } catch (error) {
        res.status(500).json({ 
            message: "Server Error", 
            error: error.message, 
            success: false 
        });
    }
}

const emergencyLogout = async(req,res)=>{
    try {
        
        let options = {
            sameSite: "strict",
            secure: false,
            httpOnly: true,
        };

        res.status(200)
            .clearCookie("token", options)
            .clearCookie("refreshToken", options)
            .json({
                message: "Logged out successfully",
                success: true
            });

    } catch (error) {
        res.status(500).json({ 
            message: "Server Error", 
            error: error.message, 
            success: false 
        });
    }
}

const currentUser = async(req, res)=>{
    try {
        let {email} = req.user;

        let user = await UserModel.findOne({email}).select("-password");

        if(!user){
            return res.status(404).json({
                message: "User does not exist",
                success: false,               
            })
        }

        res.status(200).json({
            message : "User Data Fetched",
            data : user,
            success : true
        });

    } catch (error) {
        res.status(500).json({ 
            message: "Server Error", 
            error: error.message, 
            success: false 
        });
    }
}

const updateProfile = async(req, res)=>{
    try {
        let {email} = req.user;

        let {name, bio} = req.body;

        let update = await UserModel.findOneAndUpdate(
            {email:email},
            {
                $set : {
                    name : name,
                    bio : bio
                }
            },
            {
                returnDocument : "after"
            }
        );

        if(!update){
            res.status(404).json({
                message : "User Not found",
                success: false
            });
        }

        res.status(200).json({
            message : "Profle Updated",
            success: true
        });

    } catch (error) {
        res.status(500).json({ 
            message: "Server Error", 
            error: error.message, 
            success: false 
        });
    }
}

const updatePassword = async(req,res)=>{
    try {
        let {password:existingPassword, newPassword,confirmPassword} = req.body;
        // from front end i need to pass using passowrd key

        let errMessage = checkInputValidation(existingPassword, newPassword, confirmPassword);
    
        if(errMessage){
            return res.status(400).json({
                message : errMessage,
                success : false
            })
        }

        let {email} = req.user;

        let user = await UserModel.findOne({email});

        let isPasswordCorrect = await user.isPasswordCorrect(existingPassword);

        if(!isPasswordCorrect){
            return res.status(400).json({
                message : "Current Passowrd is Invalid",
                success : false
            });
        }

        if(newPassword !== confirmPassword){
            return res.status(400).json({
                message : "New password and confirm password do not match.",
                success :false
            })
        }   

        user.password = newPassword;
        user.lastPasswordUpdated = generateDate();

        await user.save();
        res.status(200).json({
            message : "Password Changed Successfully",
            success : true
        });

    } catch (error) {
        res.status(500).json({ 
            message: "Server Error", 
            error: error.message, 
            success: false 
        });
    }
}

const fetchAllUsers = async(req, res)=>{
    try {
        let {email} = req.user; // loggedin user

        let users = await UserModel.find({
            email : {$ne : email}, 
            isEmailVerified : true
        }).select(`
            -password 
            -refreshToken 
            -emailVerificationExpiry 
            -emailVerificationToken`).lean();

        res.status(200).json({
            message : "Date Fetched",
            success : true,
            data : users
        });

    } catch (error) {
        res.status(500).json({ 
            message: "Server Error", 
            error: error.message, 
            success: false 
        });
    }
}

const generateAccessToken = async(req, res)=>{
    try {
        let incomingRefreshToken  = req.cookies?.refreshToken;
        console.log("**** incomingRefreshToken ",incomingRefreshToken)

        if (!incomingRefreshToken) {
            return res.status(401).json({
                message: "No Refresh Token provided",
                success: false
            });
        }

        let verifyToken = jwt.verify(incomingRefreshToken, process.env.JWT_REFRESH_SECRET_KEY);

        let user = await UserModel.findOne({
            _id: verifyToken.id
        }).select("-password");

        if(!user){
            return res.status(404).json({
                message : "User Does not Exists", 
                succcess : false
            });
        }

        if(incomingRefreshToken != user.refreshToken){
            return res.status(401).json({
                message : "Refresh Token is used or expired", 
                success : false
            });
        }

        let payload = {
            id : user._id,
            email : user.email
        };

        let newAccessToken = jwt.sign(payload, process.env.JWT_SECRET_KEY, {expiresIn : "1h"});
        let newRefreshToken = jwt.sign(payload,process.env.JWT_REFRESH_SECRET_KEY, {expiresIn:"2d"}); // not modifying this

        // user.refreshToken = newRefreshToken;
        // await user.save();

        let cookieOptions = {
            sameSite : "strict",
            secure: false,
            httpOnly: true, 
        };

        res.cookie("token", newAccessToken,cookieOptions)
        .cookie("refreshToken",newRefreshToken, cookieOptions) 
        .status(200).json({
            message : `Access Token Generated Successfully`,
            success : true,
        });

    } catch (error) {
        if (error.name === "TokenExpiredError" || error.name === "JsonWebTokenError") 
        {
            return res.status(401).json({
                success: false,
                message: "Refresh token expired"
            });
        }
        
        res.status(500).json({ 
            message: "Server Error", 
            error: error.message, 
            success: false 
        });
    }
}

const changeAvatar = async(req, res)=>{
    let uploadedPublicId= null;

    try {

        if (!req.file || !req.file.buffer) {
            return res.status(400).json({
                message: "Please upload an image file",
                success: false
            });
        }

        let {email} = req.user;

        let user = await UserModel.findOne({email}).select("-password");

        if(!user){
            return res.status(404).json({
                message: "User does not exist",
                success: false,               
            })
        }

        let oldPublicId = user.avatar?.publicId;

        let result = await new Promise((resolve, reject) => {
            let uploadStream = cloudinary.uploader.upload_stream(
                { folder: "avatars" },
                (error, result) => {
                    if (error) reject(error);
                    else resolve(result);
                }
            );

            Readable.from(req.file.buffer).pipe(uploadStream);
        });

        uploadedPublicId = result?.public_id;

        user.avatar = {
            publicId: result.public_id,
            url: result.secure_url,
            createdAt: result.created_at || new Date()
        };

        await user.save();

        if (oldPublicId) {
            cloudinary.uploader.destroy(oldPublicId).catch((err) => {
                console.error("Failed to delete old avatar from Cloudinary:", err.message);
            });
        }

        res.status(200).json({
            message : "Avatar Changed Succeesfully",
            success : true
        });

    } catch (error) {

        if (uploadedPublicId) {
            cloudinary.uploader.destroy(uploadedPublicId).catch((err) => {
                console.error("Rollback failed to delete new image:", err.message);
            });
        }

        return res.status(500).json({ 
            message: "Failed to update avatar", 
            error: error.message, 
            success: false 
        });
    }
}

const addSocialHandles = async(req, res)=>{
    try {
        let {email} = req.user;
        let incomingSocials = req.body;  // here it comes in req.body , does not require key

        let user = await UserModel.findOne({email}).select("-password"); 

        if(!user){
            return res.status(404).json({
                message: "User does not exist",
                success: false,               
            })
        }

        let isEmpty =  incomingSocials?.some(item => item.platform == "" || item.url == "");
        
        if(isEmpty) {
            return res.status(400).json({
                message : "Field Cannot be empty",  
                success : false
            })
        }

        // user.socials.push(...incomingSocials);

        incomingSocials.forEach(item =>{
            let platformExist =  user.socials.find(val => val.platform == item.platform);

            if(platformExist){
                platformExist.url = item.url;
            }else {
                user.socials.push(item);
            }
        });

        await user.save();        

        res.status(200).json({
            message : "Social Links Added Successfully",
            success : true
        })

    } catch (error) {
        return res.status(500).json({ 
            message: "Failed to Add Social Links", 
            error: error.message, 
            success: false 
        });
    }
}

const removeSocialHandles = async(req, res)=>{
    try {
        let {email} = req.user;
        let {platform} = req.params;  // incoming params

        let user = await UserModel.findOne({email}).select("-password"); 

        if(!user){
            return res.status(404).json({
                message: "User does not exist",
                success: false,               
            })
        }

        if(!platform){
            return res.status(400).json({
                message : "Invalid Params",
                success : false
            })
        }

        if(!socialPlatforms.includes(platform)){
            return res.status(404).json({
                message : "Invalid Social Handle",
                success : false
            })
        }

        user.socials = user.socials.filter(item => item.platform !==  platform);

        await user.save();

        res.status(200).json({
            message : "Handle Removed Successfully",
            success : true
        });

    } catch (error) {
        return res.status(500).json({ 
            message: "Failed to Delete Social Links", 
            error: error.message, 
            success: false 
        });
    }
}

const deleteUserAccount = async(req, res)=>{
    try {
        let id = req.user.id;  // only email & _id: id is attached

        let oldUser = await UserModel.findByIdAndUpdate(
            id,
            {
                $set : {
                    name : "Deleted User",
                    email : null,
                    username : null,
                    password : null,
                    lastPasswordUpdated : null,
                    bio : null,
                    avatar: { url: null, publicId: null, createdAt: null },
                    lastLogin : null,
                    previousLogin : null,
                    isEmailVerified : false,
                    socials : [],
                    refreshToken : null,
                    isDeleted : true,
                    deletedAt : Date.now()
                }
            }, { returnDocument: "before"}
        );

        if (!oldUser) {
            return res.status(404).json({ message: "User not found", success: false });
        }

        let  publicId = oldUser?.avatar?.publicId;

        if(publicId){
            cloudinary.uploader.destroy(publicId)
            .catch((err) => console.error("avatar cleanup failed", err))
        }

        let options = {
            sameSite: "strict",
            secure: false,
            httpOnly: true,
        };

        res.status(200)
            // .clearCookie("token", options)
            // .clearCookie("refreshToken", options)
            .json({
                message: "Account Deleted ",
                success: true
            });

    } catch (error) {
        return res.status(500).json({ 
            message: "Failed to Delete User Account", 
            error: error.message, 
            success: false 
        });
    }
}

// for profile 
const fetchUserGroups = async(req, res)=>{
    try {
        let loggedInUser = req.user.id; // logged in user

        let groups = await GroupModel.find({
            $or : [
                {createdBy : loggedInUser}, 
                {"members.userId" : loggedInUser}
            ]
        }).select("groupName createdBy isActive createdAt").lean();

        res.status(200).json({
            message : "User Groups Details Fetched",
            success : true,
            data : groups
        });

    } catch (error) {
        return res.status(500).json({ 
            message: "Some Issue in fetching group details", 
            error: error.message, 
            success: false 
        });
    }
}

const getUserFilesStorage = async (req, res) => {
    try {
        let loggedInUser = req.user.id;
        let filter = { senderId: loggedInUser, type: { $in: ["media", "document"]}};

        let [dmFiles, groupFiles] = await Promise.all([
            MessageModel.find(filter).select("file.mimeType file.size").lean(),
            GroupMessageModel.find(filter).select("file.mimeType file.size").lean()
        ]);

        let mergeedFiles = [...dmFiles ,...groupFiles];

        let imageSize = 0;
        let videoSize = 0;
        let audioSize = 0;
        let documentSize = 0;
        let imageCount = 0, videoCount = 0, documentCount = 0;

        for (let item of mergeedFiles) 
        {
            let mime = item.file?.mimeType || item.mimeType || "";
            let size = item.file?.size || item.size || 0;

            if (mime.startsWith("image/")) {
                imageSize += size;
                imageCount++;
            } else if (mime.startsWith("video/")) {
                videoSize += size;
                videoCount++;
            } else if (mime.startsWith("audio/")) {
                audioSize += size;
            } else {
                documentSize += size;
                documentCount++;
            }
        }

        let totalSize = imageSize + videoSize + audioSize + documentSize;

        res.status(200).json({
            success: true,
            message: "User storage details fetched",
            data: {
                totalBytes : totalSize,
                images: { bytes: imageSize, count: imageCount },
                videos: { bytes: videoSize, count: videoCount },
                audio:  { bytes: audioSize },
                documents: { bytes : documentSize, count: documentCount },
            },
        });

    }  catch (error) {
        return res.status(500).json({
            success: false,
            message: "Failed to fetch user storage details",
            error: error.message,
        });
    }
};

const getMessageStatistics = async (req, res) => {
    try {
        let loggedInUser = req.user.id;

        let [people, individualMess, grpMessage] = await Promise.all([
            ConversationModel.countDocuments({
                participants: loggedInUser
            }),

            MessageModel.countDocuments({
                senderId: loggedInUser
            }),

            GroupMessageModel.countDocuments({
                senderId: loggedInUser
            })
        ]);

        return res.status(200).json({
            success: true,
            message: "User Message Statistics fetched",
            data: {
                people,
                individualMess,
                grpMessage
            }
        });

    } catch (error) {
        return res.status(500).json({
            success: false,
            message: "Failed to fetch user message statistics",
            error: error.message
        });
    }
};

// below is the combination of above two controller

const getUserProfileStatistics = async (req, res) => {
    try {
        let loggedInUser = req.user.id;

        let fileFilter = {
            senderId: loggedInUser,
            type: { $in: ["media", "document"] }
        };

        let [people, individualMess, grpMessage, dmFiles, groupFiles] =
            await Promise.all([

                ConversationModel.countDocuments({
                    participants: loggedInUser
                }),

                MessageModel.countDocuments({
                    senderId: loggedInUser
                }),

                GroupMessageModel.countDocuments({
                    senderId: loggedInUser
                }),

                MessageModel.find(fileFilter)
                    .select("file.mimeType file.size")
                    .lean(),

                GroupMessageModel.find(fileFilter)
                    .select("file.mimeType file.size")
                    .lean()
            ]);

        let mergedFiles = [...dmFiles, ...groupFiles];

        let imageSize = 0;
        let videoSize = 0;
        let audioSize = 0;
        let documentSize = 0;

        let imageCount = 0;
        let videoCount = 0;
        let audioCount = 0;
        let documentCount = 0;

        for (let item of mergedFiles) {
            let mime = item.file?.mimeType || "";
            let size = item.file?.size || 0;

            if (mime.startsWith("image/")) {
                imageSize += size;
                imageCount++;
            } else if (mime.startsWith("video/")) {
                videoSize += size;
                videoCount++;
            } else if (mime.startsWith("audio/")) {
                audioSize += size;
                audioCount++;
            } else {
                documentSize += size;
                documentCount++;
            }
        }

        let totalSize = imageSize + videoSize + audioSize + documentSize;

        return res.status(200).json({
            success: true,
            message: "User profile statistics fetched successfully",
            data: {
                messages: {
                    individual: individualMess,
                    group: grpMessage,
                    uniquePeople: people
                },

                storage: {
                    totalBytes: totalSize,
                    images: {
                        bytes: imageSize,
                        count: imageCount
                    },
                    videos: {
                        bytes: videoSize,
                        count: videoCount
                    },
                    audio: {
                        bytes: audioSize,
                        count: audioCount
                    },
                    documents: {
                        bytes: documentSize,
                        count: documentCount
                    }
                }
            }
        });

    } catch (error) {
        return res.status(500).json({
            success: false,
            message: "Failed to fetch user profile statistics",
            error: error.message
        });
    }
};


export {
    userRegistration, 
    verifyEmailToken, 
    userLogin, 
    userLogout,
    emergencyLogout,
    currentUser, 
    updateProfile, 
    updatePassword,
    fetchAllUsers,
    generateAccessToken,
    changeAvatar,
    addSocialHandles,
    removeSocialHandles,
    deleteUserAccount,
    fetchUserGroups,
    getUserFilesStorage,
    getMessageStatistics,
    getUserProfileStatistics
};